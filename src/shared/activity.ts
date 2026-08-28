import type { SessionActivity, SessionStatus } from "./apiTypes.js";

/**
 * Whether a session has work in progress a user could stop or must wait for.
 *
 * A startup activity is excluded: the session is being opened, not worked in.
 * The exclusion can only ever remove the activity-phase reason for being
 * active, so streaming, bash, compaction, and queued prompts still count even
 * while a startup report is the latest activity.
 */
export function isSessionActive(status?: SessionStatus, activity?: SessionActivity): boolean {
  return (activity?.phase === "active" && activity.startup !== true)
    || status?.isStreaming === true
    || status?.isBashRunning === true
    || status?.isCompacting === true
    || (status?.pendingMessageCount ?? 0) > 0;
}

function activityState(status?: SessionStatus, activity?: SessionActivity): string | undefined {
  if (status === undefined) return activity?.label;
  if (status.isCompacting) return "compacting";
  if (status.isBashRunning) return "bash";
  if (status.isStreaming) return "running";
  if (status.pendingMessageCount > 0) return "queued";
  return "idle";
}

/** The single-line activity label shown in the status bar ("idle", "running", activity detail, ...). */
export function activityStateLabel(status?: SessionStatus, activity?: SessionActivity): string | undefined {
  const state = activityState(status, activity);
  if (state === undefined) return undefined;
  if (activity === undefined) return state;
  if (state !== "idle" && activity.phase === "idle") return state;
  return activity.detail !== undefined && activity.detail !== "" ? `${activity.label}: ${activity.detail}` : activity.label;
}
