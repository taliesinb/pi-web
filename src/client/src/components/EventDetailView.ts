import { LitElement, css, html, nothing, svg, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { writeClipboardText } from "../clipboard";
import { eventSections, eventStatus, type DetailSection, type DetailSegment, type SectionContent } from "../chatEventDetail";
import type { ChatPart } from "./shared";

type StripAction = "copy" | "save" | "copyPath" | "open";

const ACTION_LABEL: Readonly<Record<StripAction, string>> = {
  copy: "Copy to clipboard",
  save: "Save to disk",
  copyPath: "Copy path to clipboard",
  open: "Open",
};

function actionsFor(content: SectionContent): StripAction[] {
  if (content.kind === "image") return ["copyPath", "open", "save"];
  if (content.kind === "link") return ["copyPath"];
  if (content.kind === "text" && content.style === "code") return ["copy", "save"];
  return ["copy"];
}

function sectionTruncated(content: SectionContent): boolean {
  return (content.kind === "text" || content.kind === "diff") && content.view.truncated;
}

function wrapsWhenExpanded(content: SectionContent): boolean {
  return content.kind === "text" && (content.style === "mono" || content.style === "result" || content.style === "prose" || content.style === "error");
}

function baseName(path: string): string {
  return path.split("/").filter((p) => p !== "").pop() ?? "download";
}

function saveNameFor(section: DetailSection): string {
  const content = section.content;
  if (content.kind === "link") return baseName(content.path);
  if (content.kind === "image") return baseName(content.path);
  return section.label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + ".txt";
}

function copyTextOf(content: SectionContent): string {
  if (content.kind === "text" || content.kind === "diff") return content.text;
  if (content.kind === "link") return content.path;
  return content.path;
}

const CHEVRON = svg`<path d="M4 6.5 L8 10.5 L12 6.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"></path>`;

const ACTION_ICON: Readonly<Record<StripAction, TemplateResult>> = {
  copy: svg`<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"></rect><path d="M10.5 5.5 V3.5 A1 1 0 0 0 9.5 2.5 H3.5 A1 1 0 0 0 2.5 3.5 V9.5 A1 1 0 0 0 3.5 10.5 H5.5"></path>`,
  save: svg`<path d="M8 2.5 V9.5 M5 7 L8 10 L11 7 M3 12.5 H13"></path>`,
  open: svg`<path d="M9 3 H13 V7 M13 3 L7.5 8.5 M12 9 V12.5 A1 1 0 0 1 11 13.5 H3.5 A1 1 0 0 1 2.5 12.5 V5 A1 1 0 0 1 3.5 4 H7"></path>`,
  copyPath: svg`<path d="M6.6 9.4 L9.4 6.6 M6.9 4.9 L8.3 3.5 A2 2 0 0 1 11.1 6.3 L9.7 7.7 M6.3 8.3 L4.9 9.7 A2 2 0 0 0 7.7 12.5 L9.1 11.1"></path>`,
};

/**
 * The expanded detail view for a tool execution: labelled strips (Command,
 * File, Result, Applied diff, ...) with a smart-truncated contracted view and
 * a full view per strip, plus per-strip actions (copy/save/open).
 */
@customElement("event-detail-view")
export class EventDetailView extends LitElement {
  @property({ attribute: false }) event: ChatPart | undefined;
  /** While the event is the one in progress, style it live (yellow) like its chip. */
  @property({ type: Boolean }) running = false;
  @state() private expandedSections = new Set<number>();

  private statusClass(): string {
    if (this.event === undefined) return "ok";
    const status = eventStatus(this.event);
    return this.running && status === "ok" ? "running" : status;
  }

  private toggle(index: number): void {
    const next = new Set(this.expandedSections);
    if (next.has(index)) next.delete(index);
    else next.add(index);
    this.expandedSections = next;
  }

  private async runAction(action: StripAction, section: DetailSection): Promise<void> {
    const content = section.content;
    if (action === "copy" || action === "copyPath") {
      await writeClipboardText(copyTextOf(content));
      return;
    }
    if (action === "open" && content.kind === "image" && content.url !== undefined) {
      window.open(content.url, "_blank", "noopener");
      return;
    }
    if (action === "save") this.download(section);
  }

  private download(section: DetailSection): void {
    const content = section.content;
    const url = content.kind === "image" ? content.url : undefined;
    const anchor = document.createElement("a");
    anchor.href = url ?? URL.createObjectURL(new Blob([copyTextOf(content)], { type: "text/plain" }));
    anchor.download = saveNameFor(section);
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    if (url === undefined) window.setTimeout(() => { URL.revokeObjectURL(anchor.href); }, 1000);
  }

  override render() {
    const event = this.event;
    if (event === undefined) return nothing;
    const sections = eventSections(event);
    if (sections.length === 0) return nothing;
    return html`<section class=${`xv ${this.statusClass()}`}>${sections.map((section, index) => this.renderSection(section, index))}</section>`;
  }

  private renderSection(section: DetailSection, index: number) {
    const truncated = sectionTruncated(section.content);
    const expanded = this.expandedSections.has(index);
    const actions = actionsFor(section.content);
    const stripClass = `xv-strip ${truncated ? "toggle" : "static"}${expanded ? " open" : ""}`;
    return html`
      <div
        class=${stripClass}
        role=${truncated ? "button" : nothing}
        tabindex=${truncated ? 0 : nothing}
        aria-expanded=${truncated ? String(expanded) : nothing}
        @click=${() => { if (truncated) this.toggle(index); }}
        @keydown=${(event: KeyboardEvent) => { if (truncated && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); this.toggle(index); } }}
      >
        <span class="xv-label">${section.label}</span>
        <span class="xv-actions">
          ${actions.map((action) => html`<button
            type="button"
            class="xv-act"
            data-tip=${ACTION_LABEL[action]}
            aria-label=${ACTION_LABEL[action]}
            @click=${(event: MouseEvent) => { event.stopPropagation(); void this.runAction(action, section); }}
          ><svg viewBox="0 0 16 16">${ACTION_ICON[action]}</svg></button>`)}
        </span>
        ${truncated ? html`<span class="xv-caret"><svg viewBox="0 0 16 16" aria-hidden="true">${CHEVRON}</svg></span>` : nothing}
      </div>
      ${this.renderContent(section, expanded)}
    `;
  }

  private renderContent(section: DetailSection, expanded: boolean) {
    const content = section.content;
    if (content.kind === "link") return html`<div class="xv-content xv-mono"><div class="ln xv-path">${content.path}</div></div>`;
    if (content.kind === "image") return html`<div class="xv-content xv-image"><div class="ph">${content.caption}</div></div>`;
    const styleClass = content.kind === "diff" ? "xv-diff" : `xv-${content.style}`;
    const wrapClass = expanded && wrapsWhenExpanded(content) ? " wrap" : "";
    const tickerClass = !expanded && section.ticker === true ? " ticker" : "";
    const segments = expanded ? content.view.full : content.view.contracted;
    return html`<div class=${`xv-content ${styleClass}${expanded ? " expanded" : ""}${wrapClass}${tickerClass}`}>${segments.map(renderSegment)}</div>`;
  }

  static override styles = css`
    :host { display: block; width: 100%; max-width: 100%; min-width: 0; color: var(--pi-text); }
    .xv { border: 1px solid var(--pi-border); border-radius: 8px; overflow: hidden; background: var(--pi-bg); }
    .xv.ok { border-color: var(--pi-border); }
    .xv.error { border-color: var(--pi-danger); }
    .xv.running { border-color: #f2cc60; }
    .xv-strip { display: flex; align-items: center; gap: 8px; width: 100%; box-sizing: border-box; margin: 0; padding: 3px 8px 3px 10px; min-height: 26px; border: 0; border-top: 1px solid var(--pi-border-muted); background: #1a2028; color: var(--pi-muted); font: 600 11px system-ui, sans-serif; letter-spacing: .06em; text-transform: uppercase; text-align: left; }
    .xv-strip:first-child { border-top: 0; }
    .xv-strip.toggle { cursor: pointer; }
    .xv-strip.toggle:hover { background: #212a34; color: var(--pi-text); }
    .xv-strip.toggle:focus-visible { outline: 1px solid var(--pi-accent); outline-offset: -2px; }
    .xv.error .xv-strip { background: color-mix(in srgb, var(--pi-danger) 15%, #1a2028); color: var(--pi-danger); }
    .xv.error .xv-strip.toggle:hover { background: color-mix(in srgb, var(--pi-danger) 26%, #1a2028); color: var(--pi-danger); }
    .xv.running .xv-strip { background: color-mix(in srgb, #f2cc60 15%, #1a2028); color: #f2cc60; }
    .xv.running .xv-strip.toggle:hover { background: color-mix(in srgb, #f2cc60 26%, #1a2028); color: #f2cc60; }
    .xv-label { margin-right: auto; }
    /* actions reveal only while the mouse is over the strip bar itself */
    .xv-actions { display: inline-flex; align-items: center; gap: 1px; opacity: 0; transition: opacity .1s ease; }
    .xv-strip:hover .xv-actions { opacity: 1; }
    .xv-act { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 20px; padding: 0; border: 0; border-radius: 4px; background: transparent; color: inherit; opacity: .7; cursor: pointer; }
    .xv-act:hover { opacity: 1; background: color-mix(in srgb, currentColor 18%, transparent); }
    .xv-act svg { display: block; width: 13px; height: 13px; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; }
    /* custom tooltip with a 250ms open delay (native title delay is too long) */
    .xv-act::after { content: attr(data-tip); position: absolute; top: calc(100% + 5px); left: 50%; transform: translateX(-50%); white-space: nowrap; padding: 3px 6px; border: 1px solid var(--pi-border); border-radius: 5px; background: var(--pi-surface); color: var(--pi-text); font: 400 11px system-ui, sans-serif; text-transform: none; letter-spacing: normal; opacity: 0; pointer-events: none; z-index: 5; transition: opacity .08s ease; }
    .xv-act:hover::after { opacity: 1; transition-delay: .25s; }
    .xv-caret { flex: 0 0 auto; display: inline-flex; align-items: center; color: var(--pi-dim); }
    .xv-caret svg { display: block; width: 12px; height: 12px; transition: transform .12s ease; }
    .xv-strip.open .xv-caret svg { transform: rotate(180deg); }
    .xv.error .xv-caret, .xv.running .xv-caret { color: inherit; }
    .xv-content { margin: 0; }
    /* Thinking ticker: bottom-anchor the streamed tail and clip the top, so the
       window always ends at the newest text. Two lines plus the block padding. */
    .xv-content.ticker { box-sizing: border-box; display: flex; flex-direction: column; justify-content: flex-end; max-height: calc(2 * 1.45em + 16px); overflow: hidden; }
    .xv-content.expanded { max-height: 360px; overflow: auto; }
    .xv-content .ln { white-space: pre; }
    .xv-content.wrap .ln { white-space: pre-wrap; overflow-wrap: anywhere; }
    .xv-sep { height: 0; margin: 4px 0; border-top: 1px dashed var(--pi-dim); }
    .xv-mono { padding: 8px 10px; font: 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--pi-text); }
    .xv-path { color: var(--pi-accent); }
    .xv-result { padding: 8px 10px; background: var(--pi-bg); color: var(--pi-text); font: 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .xv-code { padding: 8px 10px; background: var(--pi-bg); color: #4ca964; font: 11px "SF Mono", "Roboto Mono", ui-monospace, Menlo, monospace; }
    .xv-prose { padding: 8px 10px; color: var(--pi-text); font: 12px system-ui, sans-serif; line-height: 1.45; }
    .xv-prose .ln { white-space: pre-wrap; overflow-wrap: anywhere; }
    .xv-error { padding: 8px 10px; background: color-mix(in srgb, var(--pi-danger) 8%, var(--pi-bg)); color: var(--pi-danger); font: 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .xv-error .ln { white-space: pre-wrap; overflow-wrap: anywhere; }
    .xv-diff { padding: 4px 0; background: var(--pi-bg); font: 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; line-height: 1.45; }
    .xv-diff .ln { padding: 0 10px; }
    .xv-diff .ln.added { background: color-mix(in srgb, var(--pi-success) 12%, transparent); color: var(--pi-success); }
    .xv-diff .ln.removed { background: color-mix(in srgb, var(--pi-danger) 12%, transparent); color: var(--pi-danger); }
    .xv-diff .ln.hunk { color: var(--pi-accent); }
    .xv-diff .ln.context { color: var(--pi-muted); }
    .xv-diff .xv-sep { margin: 4px 10px; }
    .xv-image { padding: 10px; }
    .xv-image .ph { display: grid; place-items: center; height: 130px; border-radius: 4px; background: linear-gradient(135deg, #1c2733, var(--pi-bg)); color: var(--pi-dim); font: 12px system-ui, sans-serif; }
  `;
}

function renderSegment(segment: DetailSegment) {
  if (segment.type === "sep") return html`<div class="xv-sep" aria-hidden="true"></div>`;
  const cls = segment.cls === undefined ? "ln" : `ln ${segment.cls}`;
  return html`<div class=${cls}>${segment.text}</div>`;
}
