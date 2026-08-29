/**
 * Painting of the app icon: an instance's colours through the baked masks.
 *
 * The artwork is fixed and only the colours vary between instances, so the
 * disk and the mark arrive from the build as coverage masks and this module
 * only blends and encodes. Nothing here rasterises: no path parsing, no
 * scanline fill, and no rasteriser dependency in the shipped server.
 */
import { deflateSync, inflateSync } from "node:zlib";
import { formatHexColor, type RgbColor } from "../../shared/webAppColor.js";
import { ICON_MARK_PATH } from "./webAppIconArtwork.js";
import { ICON_DESIGN_SIZE, ICON_MARK_TRANSFORM, ICON_MASKS } from "./webAppIconMasks.js";

/** The tile the icon is painted on, and the ink the mark is painted in. */
export interface WebAppIconColors {
  readonly tile: RgbColor;
  readonly ink: RgbColor;
}

/** The sizes an icon can be painted at, smallest first. */
export function webAppIconSizes(): number[] {
  return ICON_MASKS.map((mask) => mask.size).sort((left, right) => left - right);
}

/**
 * The icon as PNG bytes: a square with a full-bleed disk, transparent outside
 * it, so each platform may round it as it pleases.
 */
export function renderWebAppIconPng(size: number, colors: WebAppIconColors): Buffer {
  const mask = ICON_MASKS.find((candidate) => candidate.size === size);
  if (mask === undefined) {
    throw new Error(`No icon mask was baked for ${String(size)}px; available sizes: ${webAppIconSizes().join(", ")}`);
  }
  const coverage = inflateSync(Buffer.from(mask.data, "base64"));
  const expected = size * size * 2;
  if (coverage.length !== expected) {
    throw new Error(`The ${String(size)}px icon mask holds ${String(coverage.length)} bytes, expected ${String(expected)}`);
  }
  const pixels = new Uint8Array(size * size * 4);
  for (let pixel = 0; pixel < size * size; pixel += 1) {
    const disk = (coverage[pixel * 2] ?? 0) / 255;
    const mark = Math.min(disk, (coverage[pixel * 2 + 1] ?? 0) / 255);
    // The mark is painted onto the disk, so its share is measured against the
    // disk's own coverage; at the rim the two then fade together instead of
    // the ink showing through a transparent corner.
    const inkShare = disk === 0 ? 0 : mark / disk;
    const at = pixel * 4;
    for (let channel = 0; channel < 3; channel += 1) {
      const tile = colors.tile[channel] ?? 0;
      const ink = colors.ink[channel] ?? 0;
      pixels[at + channel] = Math.round(tile * (1 - inkShare) + ink * inkShare);
    }
    pixels[at + 3] = Math.round(disk * 255);
  }
  return encodePng(size, pixels);
}

/** The favicon: the same disk and mark as vectors, for browsers that take SVG. */
export function renderWebAppFaviconSvg(colors: WebAppIconColors): string {
  const box = String(ICON_DESIGN_SIZE);
  const center = String(ICON_DESIGN_SIZE / 2);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}" role="img" aria-label="PI WEB">`,
    `<circle cx="${center}" cy="${center}" r="${center}" fill="${formatHexColor(colors.tile)}"/>`,
    `<g transform="${ICON_MARK_TRANSFORM}"><path d="${ICON_MARK_PATH}" fill="${formatHexColor(colors.ink)}"/></g>`,
    "</svg>",
  ].join("");
}

// --- PNG ---------------------------------------------------------------------

const CRC_TABLE = ((): Uint32Array => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = (value & 1) === 1 ? 0xed_b8_83_20 ^ (value >>> 1) : value >>> 1;
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let value = 0xff_ff_ff_ff;
  for (const byte of bytes) value = (CRC_TABLE[(value ^ byte) & 0xff] ?? 0) ^ (value >>> 8);
  return (value ^ 0xff_ff_ff_ff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, checksum]);
}

function encodePng(size: number, rgba: Uint8Array): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // colour type: RGBA
  const stride = size * 4;
  const raw = Buffer.alloc(size * (stride + 1));
  for (let row = 0; row < size; row += 1) {
    raw[row * (stride + 1)] = 0; // filter: none
    Buffer.from(rgba.buffer, rgba.byteOffset + row * stride, stride).copy(raw, row * (stride + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}
