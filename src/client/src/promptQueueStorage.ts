import type { PromptAttachmentDelivery } from "../../shared/apiTypes";
import { clearStagedAttachments, loadStagedAttachments, saveStagedAttachments, type PendingAttachment } from "./promptAttachmentStaging";

/**
 * A message the user queued in the composer while the agent was busy (or behind
 * other queued drafts). The client owns this queue and submits the front draft
 * itself once the session goes idle, which is what makes queued drafts
 * editable, pausable, and deletable.
 *
 * Text and delivery persist to localStorage so a reload keeps the queue.
 * Attachment payloads follow the composer's own convention (see
 * `promptAttachmentStaging`): base64 data is kept in the in-memory staging
 * store, not localStorage, so it survives session switches within a page but
 * not a full reload.
 */
export interface QueuedDraft {
  id: string;
  text: string;
  delivery: PromptAttachmentDelivery;
  attachments: readonly PendingAttachment[];
}

const META_PREFIX = "pi-web:prompt-queue:";
const attachmentKey = (sessionKey: string, id: string): string => `${META_PREFIX}${sessionKey}::${id}`;

function browserStorage(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Load a session's queued drafts, restoring in-memory attachments by draft id. */
export function loadQueue(sessionKey: string): QueuedDraft[] {
  let raw: string | null | undefined;
  try {
    raw = browserStorage()?.getItem(META_PREFIX + sessionKey);
  } catch {
    return [];
  }
  if (raw === null || raw === undefined) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const drafts: QueuedDraft[] = [];
  for (const entry of parsed) {
    if (!isRecord(entry)) continue;
    const id = entry["id"];
    const text = entry["text"];
    if (typeof id !== "string" || typeof text !== "string") continue;
    const delivery: PromptAttachmentDelivery = entry["delivery"] === "folder" ? "folder" : "inline";
    drafts.push({ id, text, delivery, attachments: loadStagedAttachments(attachmentKey(sessionKey, id)) });
  }
  return drafts;
}

/** Persist a session's queue: text/delivery to localStorage, attachments to the staging store. */
export function saveQueue(sessionKey: string, drafts: readonly QueuedDraft[]): void {
  const meta = drafts.map((draft) => ({ id: draft.id, text: draft.text, delivery: draft.delivery }));
  const storage = browserStorage();
  try {
    if (meta.length === 0) storage?.removeItem(META_PREFIX + sessionKey);
    else storage?.setItem(META_PREFIX + sessionKey, JSON.stringify(meta));
  } catch {
    // Ignore storage write failures; the in-memory queue still drives this tab.
  }
  for (const draft of drafts) saveStagedAttachments(attachmentKey(sessionKey, draft.id), draft.attachments);
}

/** Drop the in-memory attachments staged for a single removed/submitted draft. */
export function clearDraftAttachments(sessionKey: string, id: string): void {
  clearStagedAttachments(attachmentKey(sessionKey, id));
}
