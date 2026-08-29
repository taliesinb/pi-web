#!/usr/bin/env tsx
// Bakes the app icon's coverage masks from the committed artwork.
//
// The shapes never change and only an instance's colours do, so the disk and
// the mark are filled once here, at build time, and the server only blends
// colours through the result. That keeps every scanline of rasterisation out
// of the shipped runtime.
//
// Output: src/server/webApp/webAppIconMasks.ts, which is generated and not
// committed. Run through `npm run build:app-icons`.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

/** A point in font units, with y pointing up. */
type IconPoint = readonly [x: number, y: number];

const webAppDir = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "server", "webApp");

/**
 * The mark's contours, read from `iconMark.bin`: a little-endian count of
 * contours, then each contour's point count followed by its 32-bit float
 * coordinate pairs. Binary rather than source, because a few hundred
 * flattened points are noise in a diff and mean nothing to a reader.
 */
function readMarkContours(): IconPoint[][] {
  const bytes = readFileSync(join(webAppDir, "iconMark.bin"));
  const contours: IconPoint[][] = [];
  let at = 0;
  const contourCount = bytes.readUInt32LE(at);
  at += 4;
  for (let index = 0; index < contourCount; index += 1) {
    const pointCount = bytes.readUInt32LE(at);
    at += 4;
    const contour: IconPoint[] = [];
    for (let point = 0; point < pointCount; point += 1) {
      contour.push([bytes.readFloatLE(at), bytes.readFloatLE(at + 4)]);
      at += 8;
    }
    contours.push(contour);
  }
  if (at !== bytes.length) throw new Error(`iconMark.bin has ${String(bytes.length - at)} trailing bytes`);
  return contours;
}

/** The sizes the server serves: the two the web app manifest asks for. */
const MASK_SIZES = [192, 512] as const;

/** Samples per pixel along each axis. */
const SUPERSAMPLES = 4;

/** The box the icon is laid out in; the disk fills it. */
const DESIGN_SIZE = 1000;

/** How much of the disk's diameter the mark spans. */
const GLYPH_FRACTION = 0.58;

/**
 * The mark centred in the design box with y flipped, and the same placement as
 * an SVG transform so the favicon can carry the outline's own curves.
 */
function placeMark(): { contours: IconPoint[][]; transform: string } {
  const outline = readMarkContours();
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const contour of outline) {
    for (const [x, y] of contour) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  const scale = (GLYPH_FRACTION * DESIGN_SIZE) / Math.max(maxX - minX, maxY - minY);
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;
  const round = (value: number): string => String(Math.round(value * 10000) / 10000);
  return {
    contours: outline.map((contour) =>
      contour.map(([x, y]): IconPoint => [(x - centerX) * scale + DESIGN_SIZE / 2, DESIGN_SIZE / 2 - (y - centerY) * scale]),
    ),
    transform: `translate(${round(DESIGN_SIZE / 2 - centerX * scale)} ${round(DESIGN_SIZE / 2 + centerY * scale)}) scale(${round(scale)} ${round(-scale)})`,
  };
}

interface Edge {
  readonly topY: number;
  readonly bottomY: number;
  readonly topX: number;
  readonly slope: number;
  readonly winding: number;
}

function edgesOf(contours: readonly (readonly IconPoint[])[]): Edge[] {
  const edges: Edge[] = [];
  for (const contour of contours) {
    for (const [index, point] of contour.entries()) {
      const [x0, y0] = point;
      const [x1, y1] = contour[(index + 1) % contour.length] ?? point;
      if (y0 === y1) continue;
      const downwards = y1 > y0;
      edges.push({
        topY: downwards ? y0 : y1,
        bottomY: downwards ? y1 : y0,
        topX: downwards ? x0 : x1,
        slope: (x1 - x0) / (y1 - y0),
        winding: downwards ? 1 : -1,
      });
    }
  }
  return edges;
}

/**
 * Two coverage bytes per pixel: the tile, then the mark.
 *
 * The tile fills the square. Every platform that shows an app icon rounds it
 * itself, and macOS fills anything transparent with white first, so a tile
 * with shaped corners arrives in the Dock sitting on a white card.
 */
function buildMask(size: number, contours: readonly (readonly IconPoint[])[]): Uint8Array {
  const edges = edgesOf(contours);
  const mask = new Uint8Array(size * size * 2);
  const designPerSample = DESIGN_SIZE / (size * SUPERSAMPLES);
  const step = 255 / (SUPERSAMPLES * SUPERSAMPLES);
  const coverage = new Float64Array(size * 2);

  const addSpan = (fromX: number, toX: number, channel: number): void => {
    const first = Math.max(0, Math.ceil(fromX / designPerSample - 0.5));
    const last = Math.min(size * SUPERSAMPLES - 1, Math.floor(toX / designPerSample - 0.5));
    for (let sample = first; sample <= last; sample += 1) {
      const at = Math.floor(sample / SUPERSAMPLES) * 2 + channel;
      coverage[at] = (coverage[at] ?? 0) + step;
    }
  };

  for (let row = 0; row < size; row += 1) {
    coverage.fill(0);
    for (let subRow = 0; subRow < SUPERSAMPLES; subRow += 1) {
      const y = (row * SUPERSAMPLES + subRow + 0.5) * designPerSample;
      addSpan(0, DESIGN_SIZE, 0);
      const crossings = edges
        .filter((edge) => y >= edge.topY && y < edge.bottomY)
        .map((edge) => ({ x: edge.topX + (y - edge.topY) * edge.slope, winding: edge.winding }))
        .sort((left, right) => left.x - right.x);
      let winding = 0;
      for (let index = 0; index + 1 < crossings.length; index += 1) {
        winding += crossings[index]?.winding ?? 0;
        if (winding === 0) continue;
        addSpan(crossings[index]?.x ?? 0, crossings[index + 1]?.x ?? 0, 1);
      }
    }
    for (let at = 0; at < size * 2; at += 1) {
      mask[row * size * 2 + at] = Math.min(255, Math.round(coverage[at] ?? 0));
    }
  }
  return mask;
}

function wrap(text: string, width = 116): string[] {
  const lines: string[] = [];
  for (let at = 0; at < text.length; at += width) lines.push(text.slice(at, at + width));
  return lines;
}

const placement = placeMark();
const masks = MASK_SIZES.map((size) => ({
  size,
  data: deflateSync(Buffer.from(buildMask(size, placement.contours)), { level: 9 }).toString("base64"),
}));

const source = `/**
 * The app icon's coverage masks.
 *
 * Generated by \`npm run build:app-icons\` from \`webAppIconArtwork.ts\`; not
 * committed, and not to be edited. Each mask holds two coverage bytes per
 * pixel, the disk then the mark, deflated and base64-encoded, so that painting
 * an icon is a blend rather than a rasterisation.
 */

/** The box the icon is laid out in; the disk fills it. */
export const ICON_DESIGN_SIZE = ${String(DESIGN_SIZE)};

/** Places the committed outline in that box: apply to a group around the path. */
export const ICON_MARK_TRANSFORM = ${JSON.stringify(placement.transform)};

/** A rasterised mask: two coverage bytes per pixel, deflated and base64-encoded. */
export interface IconMask {
  readonly size: number;
  readonly data: string;
}

export const ICON_MASKS: readonly IconMask[] = [
${masks
  .map(
    ({ size, data }) =>
      `  {\n    size: ${String(size)},\n    data:\n${wrap(data)
        .map((line, index, all) => `      "${line}"${index === all.length - 1 ? "," : " +"}`)
        .join("\n")}\n  },`,
  )
  .join("\n")}
];
`;

const outputPath = resolve(join(webAppDir, "webAppIconMasks.ts"));
writeFileSync(outputPath, source, "utf8");
console.log(`[app-icons] ${masks.map(({ size, data }) => `${String(size)}px ${String(data.length)} chars`).join(", ")} -> ${outputPath}`);
