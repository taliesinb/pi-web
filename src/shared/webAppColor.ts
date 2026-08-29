/**
 * Colours for the installable web app: the icon tile, and the glyph drawn on
 * it.
 *
 * Every PI WEB instance a browser can install as a desktop app wears the same
 * mark in a different colour, so two dock entries are told apart at a glance.
 * The production tile is fixed; a variant's tile is its name's hash taken as a
 * hue, held at production's lightness and chroma in Oklch, so all of them read
 * as equally dark and equally saturated whatever hue they land on.
 */

/** A colour as sRGB bytes. */
export type RgbColor = readonly [red: number, green: number, blue: number];

/** Lightness, chroma and hue in degrees, in the Oklch space. */
export interface OklchColor {
  readonly lightness: number;
  readonly chroma: number;
  readonly hueDegrees: number;
}

/** The production tile: the PI WEB purple. */
export const PRODUCTION_TILE_COLOR: RgbColor = [0x6d, 0x28, 0xd9];

/** Ink for a dark tile. */
const LIGHT_INK: RgbColor = [0xf4, 0xf4, 0xf8];

/** Ink for a light tile. */
const DARK_INK: RgbColor = [0x0a, 0x0a, 0x0f];

/**
 * The glyph is drawn in near-black, which reads on every tile down to about
 * this Oklch lightness; below it the tile is dark enough that the glyph would
 * disappear, so the ink flips to near-white.
 */
const INK_FLIP_LIGHTNESS = 0.35;

/** The ink for a tile: near-black, unless the tile is too dark to bear it. */
export function inkColorFor(tile: RgbColor): RgbColor {
  return srgbToOklch(tile).lightness >= INK_FLIP_LIGHTNESS ? DARK_INK : LIGHT_INK;
}

/**
 * The tile for a variant name: production's lightness and chroma at a hue
 * derived from the name. Names are hashed rather than assigned from a palette
 * so that any name gets a colour without a registry, and scrambled so that
 * similar names ("mcp1", "mcp2") do not land on neighbouring hues.
 */
export function variantTileColor(variantName: string): RgbColor {
  const reference = srgbToOklch(PRODUCTION_TILE_COLOR);
  return oklchToSrgb({ ...reference, hueDegrees: hueForName(variantName) });
}

/**
 * The yellow-olive arc, which the hash skips. Held at production's lightness
 * and chroma these hues render as mud rather than as a colour: yellow only
 * reads as yellow when it is much lighter than the rest of the wheel, and
 * matching that would make one variant's tile stand out from every other.
 */
const EXCLUDED_HUE_START = 50;
const EXCLUDED_HUE_END = 130;

/** The hue in degrees a variant name hashes to. */
export function hueForName(name: string): number {
  let hash = 0x9e_37_79_b9;
  for (let index = 0; index < name.length; index += 1) {
    hash = Math.imul(hash ^ name.charCodeAt(index), 0x01_00_01_93) >>> 0;
  }
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c_1b_3c_6d) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 12), 0x29_7a_2d_39) >>> 0;
  hash = (hash ^ (hash >>> 15)) >>> 0;
  const usableSpan = 360 - (EXCLUDED_HUE_END - EXCLUDED_HUE_START);
  return (EXCLUDED_HUE_END + ((hash % (usableSpan * 10)) / 10)) % 360;
}

/** `#rrggbb` for a colour. */
export function formatHexColor(color: RgbColor): string {
  return `#${color.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

/** Parses `#rgb`, `rgb`, `#rrggbb` or `rrggbb`; undefined when it is none of those. */
export function parseHexColor(text: string): RgbColor | undefined {
  const digits = text.trim().replace(/^#/, "");
  if (!/^([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(digits)) return undefined;
  const width = digits.length / 3;
  const channel = (index: number): number => {
    const hex = digits.slice(index * width, index * width + width);
    return Number.parseInt(width === 1 ? `${hex}${hex}` : hex, 16);
  };
  return [channel(0), channel(1), channel(2)];
}

export function srgbToOklch(color: RgbColor): OklchColor {
  const red = srgbChannelToLinear(color[0]);
  const green = srgbChannelToLinear(color[1]);
  const blue = srgbChannelToLinear(color[2]);
  const long = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
  const medium = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  const short = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
  const lightness = 0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short;
  const greenRed = 1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short;
  const blueYellow = 0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short;
  const chroma = Math.hypot(greenRed, blueYellow);
  const hueDegrees = ((Math.atan2(blueYellow, greenRed) * 180) / Math.PI + 360) % 360;
  return { lightness, chroma, hueDegrees };
}

/**
 * Oklch to sRGB, reducing chroma until the colour fits the gamut: at a fixed
 * lightness some hues (saturated blues especially) would otherwise clip a
 * channel, which shifts the hue away from the one that was asked for.
 */
export function oklchToSrgb(color: OklchColor): RgbColor {
  let chroma = color.chroma;
  for (;;) {
    const linear = oklchToLinearSrgb({ ...color, chroma });
    const inside = linear.every((channel) => channel >= -0.001 && channel <= 1.001);
    if (inside || chroma <= 0.002) {
      return [linearChannelToSrgb(linear[0]), linearChannelToSrgb(linear[1]), linearChannelToSrgb(linear[2])];
    }
    chroma -= 0.002;
  }
}

function oklchToLinearSrgb({ lightness, chroma, hueDegrees }: OklchColor): [number, number, number] {
  const hue = (hueDegrees * Math.PI) / 180;
  const greenRed = chroma * Math.cos(hue);
  const blueYellow = chroma * Math.sin(hue);
  const long = (lightness + 0.3963377774 * greenRed + 0.2158037573 * blueYellow) ** 3;
  const medium = (lightness - 0.1055613458 * greenRed - 0.0638541728 * blueYellow) ** 3;
  const short = (lightness - 0.0894841775 * greenRed - 1.291485548 * blueYellow) ** 3;
  return [
    4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
    -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
    -0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short,
  ];
}

function srgbChannelToLinear(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function linearChannelToSrgb(channel: number): number {
  const clamped = Math.min(1, Math.max(0, channel));
  const encoded = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
  return Math.round(encoded * 255);
}
