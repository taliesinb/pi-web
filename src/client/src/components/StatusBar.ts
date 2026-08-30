import { LitElement, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { SessionActivity, SessionStatus } from "../api";
import { activityStateLabel, isSessionActive } from "../../../shared/activity";
import { thinkingLevelLabel } from "../../../shared/thinkingLevels";
import { formatCost, formatTokenCount } from "../utils/format";
import { renderSessionWarningIcon, statusBarStyles } from "./shared";

export interface StatusBarWarningControlContent {
  countText: string;
  accessibleLabel: string;
}

export function statusBarWarningControlContent(count: number, expanded: boolean): StatusBarWarningControlContent | undefined {
  if (!Number.isInteger(count) || count <= 0) return undefined;
  const warningText = `${String(count)} ${count === 1 ? "warning" : "warnings"}`;
  return {
    countText: String(count),
    accessibleLabel: expanded ? `Minimise ${warningText}` : `Show ${warningText} in the warning area`,
  };
}

@customElement("status-bar")
export class StatusBar extends LitElement {
  @property({ attribute: false }) status?: SessionStatus;
  @property({ type: Number }) warningCount = 0;
  @property({ type: Boolean }) warningsExpanded = false;
  @property({ attribute: false }) onToggleWarnings?: () => void;
  @property({ attribute: false }) activity?: SessionActivity;
  @property({ type: Boolean }) isSendingPrompt = false;
  @property({ attribute: false }) onSelectModel?: () => void;
  @property({ attribute: false }) onSelectThinking?: () => void;

  private readonly handleToggleWarnings = (): void => {
    this.onToggleWarnings?.();
  };

  override render() {
    const status = this.status;
    if (status === undefined) return html`<div class="bar muted">No session status yet</div>`;
    const context = status.contextUsage;
    const contextText = context
      ? context.percent == null
        ? `context ${formatTokenCount(context.contextWindow)}`
        : `${context.percent.toFixed(1)}%/${formatTokenCount(context.contextWindow)}`
      : "context unknown";
    const tokens = status.tokens;
    const warningControl = statusBarWarningControlContent(this.warningCount, this.warningsExpanded);
    const active = this.isSendingPrompt || isSessionActive(status, this.activity);
    const activityLabel = this.isSendingPrompt ? "Sending your message\u2026" : activityStateLabel(status, this.activity);
    const modelProvider = status.model?.provider !== undefined && status.model.provider !== "" ? `${status.model.provider}/` : "";
    const modelLabel = `${modelProvider}${status.model?.id ?? "no model"}`;
    const effortLabel = thinkingLevelLabel(status.thinkingLevel);
    return html`
      <div class="bar">
        ${activityLabel === undefined ? null : html`<span class=${active ? "activity active" : "activity"}>${activityLabel}</span>`}
        ${warningControl === undefined || this.onToggleWarnings === undefined ? null : html`
          <button
            type="button"
            class="warning-toggle"
            title=${warningControl.accessibleLabel}
            aria-label=${warningControl.accessibleLabel}
            aria-expanded=${String(this.warningsExpanded)}
            @click=${this.handleToggleWarnings}
          >
            ${renderSessionWarningIcon("warning", "warning-toggle-icon")}
            <span>${warningControl.countText}</span>
          </button>
        `}
        ${this.onSelectModel === undefined ? null : html`<button class="selector" title="Select model" @click=${() => this.onSelectModel?.()}>${modelLabel}</button>`}
        ${this.onSelectThinking === undefined ? null : html`<button class="selector" title="Set thinking effort" @click=${() => this.onSelectThinking?.()}>${effortLabel} effort</button>`}        <span>↑${formatTokenCount(tokens.input)}</span>
        <span>↓${formatTokenCount(tokens.output)}</span>
        <span class="context">${contextText}</span>
        <span>${formatCost(status.cost)}</span>
        ${status.pendingMessageCount > 0 ? html`<span>${String(status.pendingMessageCount)} queued</span>` : null}
      </div>
    `;
  }

  static override styles = statusBarStyles;
}
