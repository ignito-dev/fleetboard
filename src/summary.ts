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
  type ThreadStatus,
} from "./t3/status.ts";
import type { HostResources, ThreadShell } from "./t3/wire.ts";

// Decimal gigabytes, matching the figures T3 Code itself reports.
const GB = 1e9;
// Enough to fill a single-machine wall without sending an entire project's history.
const MAX_COMPLETIONS = 16;
const MAX_NUMBERED_AGENTS = 256;
// An offline machine stays on the wall briefly so a drop is noticeable, then disappears.
export const OFFLINE_HIDE_MS = 5 * 60_000;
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
  readonly parentId?: string;
  readonly delegatedBy?: {
    group: number;
    machine: string | null;
    title: string;
    provider: string;
    localSubagents: number;
    subagents: number;
  };
  readonly localSubagents?: number;
  readonly groupSize?: number;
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
  readonly offlineSince: number | null;
  readonly load: LoadSummary | null;
  readonly counts: { readonly attention: number; readonly working: number; readonly unread: number };
  readonly threads: ReadonlyArray<ThreadSummary>;
  readonly completed: ReadonlyArray<{ title: string; project: string | null; provider: string; since: string }>;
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

// Older servers only send pending tasks. Follow T3's count by task and child thread,
// since a provider can report the same agent more than once.
function reportedSubagents(thread: ThreadShell): number {
  if (thread.runningSubagentCount !== undefined) return thread.runningSubagentCount;
  if (!thread.pendingBackgroundTasks?.length) return 0;
  const tasks = new Map<string | number, string | null>();
  for (const [index, task] of thread.pendingBackgroundTasks.entries()) {
    if (task.kind !== "subagent") continue;
    const key = task.taskId ?? index;
    tasks.set(key, tasks.get(key) ?? task.childThreadId ?? null);
  }
  const children = new Set<string>();
  let anonymous = 0;
  for (const id of tasks.values()) {
    if (id === null) anonymous++;
    else children.add(id);
  }
  return children.size + anonymous;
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

type Family = { count: number; byHost: Map<MachineState, number> };
const activeChild = (status: ThreadStatus) => status !== "ready" && status !== "failed" && status !== "limited";
const familyKey = (environment: string, parent: string) => JSON.stringify([environment, parent]);

function localParent(thread: ThreadShell, machine: MachineState): string | null {
  if (thread.lineage.relationshipToParent === "subagent") {
    return thread.lineage.parentThreadId ?? thread.lineage.rootThreadId;
  }
  const from = thread.delegatedFrom;
  return from && from.environmentId === machine.environmentId ? from.threadId : null;
}

// Show each request once, then group active work with its parent even if the
// child started first. A parent can be absent from a partial shell snapshot.
function agentRows(rows: ThreadSummary[], machine: MachineState, families: ReadonlyMap<string, Family>): ThreadSummary[] {
  rows.sort((a, b) => Date.parse(a.since ?? "") - Date.parse(b.since ?? ""));
  const children = new Map<string, ThreadSummary[]>();
  for (const row of rows) {
    if (!row.parentId) continue;
    const siblings = children.get(row.parentId) ?? [];
    siblings.push(row);
    children.set(row.parentId, siblings);
  }

  const remaining = new Map(rows.map(row => [row.id, row]));
  const result: ThreadSummary[] = [];
  function append(row: ThreadSummary) {
    const direct = children.get(row.id) ?? [];
    // The badge covers the whole family. Only local children belong on this card.
    const family = machine.environmentId && families.get(familyKey(machine.environmentId, row.id));
    const remote = family ? family.count - (family.byHost.get(machine) ?? 0) : 0;
    const accounted = direct.filter(child => activeChild(child.status)).length + remote;
    const subagents = Math.max(row.subagents, accounted);
    result.push(subagents ? { ...row, subagents, localSubagents: subagents - remote } : row);
    for (const child of direct) {
      if (!child.attention && remaining.delete(child.id)) append(child);
    }

    // A provider can report a count without titles or timestamps. Descriptions
    // can contain raw prompts. Bound expansion of an untrusted numeric field.
    const missing = subagents - accounted;
    const grouped = missing > MAX_NUMBERED_AGENTS;
    const placeholders = grouped ? 1 : missing;
    for (let i = 1; i <= placeholders; i++) {
      const n = accounted + i;
      result.push({
        id: `subagent:${row.id}:${n}`,
        parentId: row.id,
        title: grouped ? `${missing} subagents` : `Subagent ${n}`,
        ...(grouped && { groupSize: missing }),
        project: row.project,
        status: "working",
        attention: false,
        unread: false,
        provider: "",
        model: null,
        branch: null,
        since: null,
        subagents: 0,
        error: null,
      });
    }
  }
  for (const row of rows) {
    if (row.parentId && !row.attention && remaining.has(row.parentId)) continue;
    if (remaining.delete(row.id)) append(row);
  }
  // Even inconsistent lineage (a cycle) must not silently drop a running agent.
  for (const row of remaining.values()) {
    remaining.delete(row.id);
    append(row);
  }
  // Stable sort keeps families together within each priority.
  const rank = (row: ThreadSummary) => row.attention ? 0 : row.unread ? 2 : 1;
  return result.sort((a, b) => rank(a) - rank(b));
}

// Count direct children across all hosts before rendering any card or page.
// A child can also be a parent, with a separate set of workers of its own.
export function summarizeFleet(machines: readonly MachineState[], now: number): MachineSummary[] {
  const sources = new Map<string, MachineState>();
  const families = new Map<string, Family>();
  for (const host of machines) {
    if (host.environmentId) sources.set(host.environmentId, host);
    for (const thread of host.threads.values()) {
      if (!isListed(thread)) continue;
      const local = localParent(thread, host);
      const environment = local ? host.environmentId : thread.delegatedFrom?.environmentId;
      const parent = local ?? thread.delegatedFrom?.threadId;
      if (!environment || !parent) continue;
      if (!activeChild(deriveStatus(thread))) continue;
      const key = familyKey(environment, parent);
      const family = families.get(key) ?? { count: 0, byHost: new Map<MachineState, number>() };
      family.count++;
      family.byHost.set(host, (family.byHost.get(host) ?? 0) + 1);
      families.set(key, family);
    }
  }
  return machines.map(machine => machineSummary(machine, now, sources, families));
}

export function summarizeMachine(machine: MachineState, now: number): MachineSummary {
  return summarizeFleet([machine], now)[0]!;
}

/** Hide a machine from the wall once it has been offline for five minutes. */
export function isVisibleOnWall(
  machine: Pick<MachineSummary, "phase" | "lastSeenAt" | "offlineSince">,
  now: number,
): boolean {
  if (machine.phase !== "offline") return true;
  const since = machine.offlineSince ?? machine.lastSeenAt;
  return since === null || now - since < OFFLINE_HIDE_MS;
}

function machineSummary(
  machine: MachineState,
  now: number,
  sources: ReadonlyMap<string, MachineState>,
  families: ReadonlyMap<string, Family>,
): MachineSummary {
  const rows: ThreadSummary[] = [];
  const groups = new Map<string, number>();
  const completed: { thread: ThreadShell; since: string; time: number }[] = [];

  for (const thread of machine.threads.values()) {
    if (!isListed(thread)) continue;
    const status = deriveStatus(thread);
    const from = thread.delegatedFrom;
    const parentId = localParent(thread, machine);
    if ((parentId || from) && status === "ready") continue;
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

    let delegatedBy: ThreadSummary["delegatedBy"];
    if (from && !parentId) {
      // Titles can collide. Send a card-local group number instead of the environment ID.
      const key = familyKey(from.environmentId, from.threadId);
      const family = families.get(key);
      const group = groups.get(key) ?? groups.size + 1;
      groups.set(key, group);
      const source = sources.get(from.environmentId);
      const parent = source?.threads.get(from.threadId);
      delegatedBy = {
        group,
        machine: source?.label ?? null,
        title: parent?.title ?? from.title,
        provider: parent?.providerInstanceId ?? "",
        localSubagents: family?.byHost.get(machine) ?? 0,
        subagents: Math.max(family?.count ?? 0, parent ? reportedSubagents(parent) : 0),
      };
    }
    rows.push({
      id: thread.id,
      ...(parentId && { parentId }),
      ...(delegatedBy && { delegatedBy }),
      title: thread.title,
      project: machine.projects.get(thread.projectId)?.title ?? null,
      status,
      attention: needsAttention(status),
      unread,
      provider: thread.providerInstanceId,
      model: thread.modelSelection?.model ?? null,
      branch: thread.branch,
      since: since(thread, status),
      subagents: reportedSubagents(thread),
      error: status === "failed" || status === "limited" ? shortError(thread.lastError) : null,
    });
  }

  const threads = agentRows(rows, machine, families);
  return {
    id: machine.id,
    name: machine.label,
    phase: machine.phase,
    error: machine.error,
    serverVersion: machine.serverVersion,
    lastSeenAt: machine.lastSeenAt,
    offlineSince: machine.offlineSince,
    load: machine.host ? summarizeLoad(machine.host) : null,
    counts: {
      attention: threads.filter((thread) => thread.attention).length,
      working: threads.reduce((sum, row) => sum + (WORKING.has(row.status) ? row.groupSize ?? 1 : 0), 0),
      unread: threads.filter((thread) => thread.unread).length,
    },
    threads,
    completed: completed.sort((a, b) => b.time - a.time).slice(0, MAX_COMPLETIONS).map(({ thread, since }) => ({
      title: thread.title,
      project: machine.projects.get(thread.projectId)?.title ?? null,
      provider: thread.providerInstanceId,
      since,
    })),
  };
}
