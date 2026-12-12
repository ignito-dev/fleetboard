// What a display receives: per machine, connection state, load, and the threads worth
// showing on a wall. Titles and names only; nothing from a transcript leaves the hub.

import type { ConnectionPhase, MachineState } from "./t3/connection.ts";
import {
  deriveStatus,
  hasUnseenCompletion,
  isListed,
  isSettled,
  isSnoozed,
  latestRunCompletedAt,
  needsAttention,
  pendingRequestOf,
  type ChildRequest,
  type ThreadStatus,
} from "./t3/status.ts";
import type { HostResources, ThreadShell } from "./t3/wire.ts";

// Decimal gigabytes, matching the figures T3 Code itself reports.
const GB = 1e9;
// Enough to fill a single-machine wall without sending an entire project's history.
const MAX_COMPLETIONS = 16;
const WORKING: ReadonlySet<ThreadStatus> = new Set(["preparing", "working", "waiting"]);

export interface ThreadSummary {
  readonly id: string;
  readonly title: string;
  readonly project: string | null;
  readonly status: ThreadStatus;
  readonly attention: boolean;
  readonly unread: boolean;
  readonly provider: string;
  readonly model: string | null;
  readonly branch: string | null;
  /** When the current state began: the request, the run start, or the completion. */
  readonly since: string | null;
  readonly subagents: number;
  readonly error: string | null;
}

export interface LoadSummary {
  readonly sampledAt: number;
  readonly cpuPercent: number;
  readonly cpuCount: number;
  readonly memoryUsedPercent: number;
  readonly memoryAvailableGb: number;
  readonly memoryTotalGb: number;
  readonly disks: ReadonlyArray<{
    readonly name: string;
    readonly freeGb: number;
    readonly totalGb: number;
    readonly usedPercent: number;
  }>;
}

export interface MachineSummary {
  readonly id: string;
  readonly name: string;
  readonly phase: ConnectionPhase;
  readonly error: string | null;
  readonly serverVersion: string | null;
  readonly lastSeenAt: number | null;
  readonly load: LoadSummary | null;
  readonly counts: { readonly attention: number; readonly working: number; readonly unread: number };
  readonly threads: ReadonlyArray<ThreadSummary>;
  readonly completed: ReadonlyArray<{ title: string; project: string | null; since: string }>;
}

const round1 = (value: number) => Math.round(value * 10) / 10;
const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

function summarizeLoad(host: HostResources): LoadSummary {
  return {
    sampledAt: host.sampledAt,
    cpuPercent: Math.round(host.cpuUtilization * 100),
    cpuCount: host.cpuCount,
    memoryUsedPercent: percent(host.totalMemoryBytes - host.availableMemoryBytes, host.totalMemoryBytes),
    memoryAvailableGb: round1(host.availableMemoryBytes / GB),
    memoryTotalGb: round1(host.totalMemoryBytes / GB),
    disks: (host.disks ?? []).map((disk) => ({
      name: disk.label ?? (disk.mount === "/" ? "System" : disk.mount),
      freeGb: round1(disk.freeBytes / GB),
      totalGb: round1(disk.totalBytes / GB),
      usedPercent: percent(disk.totalBytes - disk.freeBytes, disk.totalBytes),
    })),
  };
}

/** A subagent waiting on the user shows on the listed thread it belongs to. */
function childRequests(threads: Iterable<ThreadShell>): Map<string, ChildRequest> {
  const byRoot = new Map<string, ChildRequest>();
  for (const thread of threads) {
    if (thread.lineage.relationshipToParent !== "subagent" || thread.deletedAt !== null) continue;
    const request = pendingRequestOf(thread);
    if (request === null) continue;
    const root = thread.lineage.rootThreadId;
    if (byRoot.get(root) !== "approval") byRoot.set(root, request);
  }
  return byRoot;
}

function since(thread: ThreadShell, status: ThreadStatus): string | null {
  if (status === "approval" || status === "input") {
    return thread.pendingRuntimeRequest?.createdAt ?? thread.updatedAt;
  }
  if (WORKING.has(status)) return thread.activityRunStartedAt ?? thread.updatedAt;
  return thread.latestRunCompletedAt ?? thread.updatedAt;
}

// Provider errors can run to paragraphs; a display needs the gist.
function shortError(error: string | null | undefined): string | null {
  const firstLine = error?.split("\n")[0]?.trim();
  if (!firstLine) return null;
  return firstLine.length > 140 ? `${firstLine.slice(0, 139)}…` : firstLine;
}

const rank = (thread: ThreadSummary) => (thread.attention ? 0 : WORKING.has(thread.status) ? 1 : 2);

export function summarizeMachine(machine: MachineState, now: number): MachineSummary {
  const requests = childRequests(machine.threads.values());
  const threads: ThreadSummary[] = [];
  const completed: { thread: ThreadShell; since: string; time: number }[] = [];

  for (const thread of machine.threads.values()) {
    if (!isListed(thread)) continue;
    const status = deriveStatus(thread, requests.get(thread.id) ?? null);
    // T3 Code files a settled or snoozed thread away, so its old failure or unread result is
    // not a standing call for attention. A request for the user still shows.
    const snoozed = isSnoozed(thread, now);
    const putAway = isSettled(thread) || snoozed;
    if (putAway && (status === "failed" || status === "limited")) continue;
    if (status === "ready" && (snoozed || thread.status !== "completed")) continue;
    const unread = status === "ready" && !putAway && hasUnseenCompletion(thread);
    if (status === "ready" && !unread) {
      const ended = latestRunCompletedAt(thread);
      if (!ended) continue;
      const time = Date.parse(ended);
      if (Number.isFinite(time)) completed.push({ thread, since: ended, time });
      continue;
    }

    threads.push({
      id: thread.id,
      title: thread.title,
      project: machine.projects.get(thread.projectId)?.title ?? null,
      status,
      attention: needsAttention(status),
      unread,
      provider: thread.providerInstanceId,
      model: thread.modelSelection?.model ?? null,
      branch: thread.branch,
      since: since(thread, status),
      subagents: thread.runningSubagentCount ?? 0,
      error: status === "failed" || status === "limited" ? shortError(thread.lastError) : null,
    });
  }

  // Longest-waiting first within each group, so the oldest unanswered request leads.
  threads.sort(
    (a, b) => rank(a) - rank(b) || Date.parse(a.since ?? "") - Date.parse(b.since ?? ""),
  );

  return {
    id: machine.id,
    name: machine.label,
    phase: machine.phase,
    error: machine.error,
    serverVersion: machine.serverVersion,
    lastSeenAt: machine.lastSeenAt,
    load: machine.host ? summarizeLoad(machine.host) : null,
    counts: {
      attention: threads.filter((thread) => thread.attention).length,
      working: threads.filter((thread) => WORKING.has(thread.status)).length,
      unread: threads.filter((thread) => thread.unread).length,
    },
    threads,
    completed: completed.sort((a, b) => b.time - a.time).slice(0, MAX_COMPLETIONS).map(({ thread, since }) => ({
      title: thread.title,
      project: machine.projects.get(thread.projectId)?.title ?? null,
      since,
    })),
  };
}
