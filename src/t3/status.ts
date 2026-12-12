// Thread status as T3 Code's own thread list shows it. Ported from the T3 Code repository at
// 0.1.15: packages/client-runtime/src/state/threadStatus.ts and models.ts (shellRuntime,
// presentThreadShell). Keep the rules in step with those files when the server version moves.

import type { ThreadShell } from "./wire.ts";

export type ThreadStatus =
  | "approval"
  | "input"
  | "request"
  | "preparing"
  | "working"
  | "waiting"
  | "failed"
  | "limited"
  | "ready";

export type ChildRequest = "approval" | "user_input";

/** The statuses T3 Code raises a notification for. */
const ATTENTION: ReadonlySet<ThreadStatus> = new Set([
  "approval",
  "input",
  "request",
  "failed",
  "limited",
]);

export const needsAttention = (status: ThreadStatus): boolean => ATTENTION.has(status);

/** Subagents, side chats and workflow steps live inside their parent and are not listed. */
export const isListed = (thread: ThreadShell): boolean =>
  thread.lineage.relationshipToParent !== "subagent" &&
  thread.lineage.sideChat !== true &&
  thread.lineage.workflowStep !== true &&
  thread.deletedAt === null &&
  thread.archivedAt === null;

export function pendingRequestOf(thread: ThreadShell): ChildRequest | null {
  const kind = thread.pendingRuntimeRequest?.kind;
  if (kind === undefined || kind === "auth_refresh") return null;
  return kind === "user_input" ? "user_input" : "approval";
}

// Commands and monitors are as often a dev server as a wait, so they hold the thread only
// when the agent marked them awaited.
function backgroundWorkHolds(thread: ThreadShell): boolean {
  return (thread.pendingBackgroundTasks ?? []).some(
    (task) => task.awaited === true || (task.kind !== "command" && task.kind !== "monitor"),
  );
}

function runtimeStatus(thread: ThreadShell): ThreadShell["status"] | null {
  const parkAtIdle = backgroundWorkHolds(thread) && thread.status !== "failed";
  if (thread.latestRunId === null && !parkAtIdle) return null;
  return parkAtIdle ? "idle" : (thread.activityRunStatus ?? thread.status);
}

export function latestRunCompletedAt(thread: ThreadShell): string | null {
  if (thread.latestRunId === null) return null;
  if (thread.latestRunCompletedAt !== undefined) return thread.latestRunCompletedAt;
  const settled =
    thread.status === "idle" ||
    ["completed", "interrupted", "failed", "cancelled", "rolled_back"].includes(thread.status);
  return settled ? thread.updatedAt : null;
}

function after(later: string | null, earlier: string): boolean {
  const laterMs = Date.parse(later ?? "");
  const earlierMs = Date.parse(earlier);
  if (Number.isNaN(laterMs) || Number.isNaN(earlierMs)) return true;
  return laterMs > earlierMs;
}

/** A finished run nobody has opened since. Needs a visit on record to compare against. */
export function hasUnseenCompletion(thread: ThreadShell): boolean {
  const completedAt = latestRunCompletedAt(thread);
  if (completedAt === null || Number.isNaN(Date.parse(completedAt))) return false;
  if (thread.status === "interrupted" || thread.status === "cancelled") return false;
  if (!thread.lastVisitedAt) return false;
  return after(completedAt, thread.lastVisitedAt);
}

function hasUnseenFailure(thread: ThreadShell): boolean {
  if (!thread.lastVisitedAt) return true;
  return after(latestRunCompletedAt(thread), thread.lastVisitedAt);
}

export function deriveStatus(thread: ThreadShell, childRequest: ChildRequest | null): ThreadStatus {
  const own = pendingRequestOf(thread);
  if (own === "approval" || childRequest === "approval") return "approval";
  if (own === "user_input" || childRequest === "user_input") return "input";
  if ((thread.pendingGuestMessageCount ?? 0) > 0) return "request";

  const runtime = runtimeStatus(thread);
  if (runtime === "running" && thread.blockedOnThreadWait === true) return "waiting";
  if (runtime === "preparing") return "preparing";
  if (runtime !== null && ["queued", "starting", "running", "waiting"].includes(runtime)) {
    return "working";
  }
  if (runtime === "idle") return "waiting";
  if (runtime === "failed") {
    if (thread.lastErrorClass === "usage_limit") return "limited";
    // A failure someone has already opened reads as done, like a seen completion.
    return thread.status === "failed" && !hasUnseenFailure(thread) ? "ready" : "failed";
  }
  return "ready";
}

export function isSnoozed(thread: ThreadShell, now: number): boolean {
  const until = Date.parse(thread.snoozedUntil ?? "");
  return !Number.isNaN(until) && until > now;
}

// Assumption: `settledOverride` is the user's explicit choice and wins over `settledAt`.
export function isSettled(thread: ThreadShell): boolean {
  if (thread.settledOverride !== null) return thread.settledOverride === "settled";
  return thread.settledAt !== null;
}
