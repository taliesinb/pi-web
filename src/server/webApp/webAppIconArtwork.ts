/**
 * The app icon's mark: U+1D745 MATHEMATICAL BOLD ITALIC SMALL PI.
 *
 * Committed as path data rather than read from a font, because the servers
 * that draw it run on machines with no such font installed. The build fills it
 * into coverage masks and computes its placement on the disk; the runtime uses
 * it as it stands, for the SVG favicon.
 *
 * Extracted once from STIX General Bold Italic, which is licensed under the
 * SIL Open Font License 1.1, Copyright (c) 2001-2021 by the STI Pub Companies.
 */

/**
 * The outline, as SVG path data, with the y axis pointing up in a 1000-unit em
 * square. `iconMark.bin` beside this file holds the same outline flattened to
 * float32 contours, which the build fills into coverage masks.
 */
export const ICON_MARK_PATH =
  "M590 449H292C179 449 123 399 69 304H92C129 352 170 358 210 358L139 157C129 128 112 100 81 89C48 77 39 61 39 38" +
  "C39 4 66 -13 110 -13C240 -13 260 239 304 358H365C343 277 319 212 303 137C300 121 296 98 296 76C296 34 313 -7 3" +
  "69 -7C451 -7 511 63 526 128L502 134C479 75 453 63 437 63C413 63 403 99 403 124C403 187 439 311 456 358H569Z";
