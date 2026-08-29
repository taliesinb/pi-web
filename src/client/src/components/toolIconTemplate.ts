import { html } from "lit";
import type { ToolIcon } from "../toolIcons";

/** Render a resolved tool icon: emoji glyph, colour SVG, or tinted mono SVG. */
export function renderToolIcon(icon: ToolIcon) {
  if (icon.kind === "emoji") return html`<span class="chip-glyph">${icon.glyph}</span>`;
  if (icon.kind === "image") return html`<img class="chip-img" src=${icon.url} alt="" aria-hidden="true" />`;
  return html`<i class="chip-img chip-tinted" style=${`--chip-mask:url(${icon.url}); --chip-tint:${icon.color}`} aria-hidden="true"></i>`;
}
