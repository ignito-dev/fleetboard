import assert from "node:assert/strict";
import { test } from "node:test";

import { summarizeMachine } from "../src/summary.ts";
import type { MachineState } from "../src/t3/connection.ts";
import { applyShellItem } from "../src/t3/shell.ts";
import { deriveStatus, hasUnseenCompletion } from "../src/t3/status.ts";
import type { ThreadShell } from "../src/t3/wire.ts";

const thread = (overrides: Partial<ThreadShell> = {}): ThreadShell => ({
  id: "t1",
  projectId: "p1",
  title: "Thread",
  providerInstanceId: "claudeAgent",
  branch: null,
  lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: "t1" },
  // The server reports "idle" only for a thread that has never run.
  status: "completed",
  latestRunId: "r1",
  pendingRuntimeRequest: null,
  updatedAt: "2026-12-11T10:00:00.000Z",
  archivedAt: null,
  deletedAt: null,
  settledOverride: null,
  settledAt: null,
  ...overrides,
});

const machine = (threads: ThreadShell[]): MachineState => ({
  id: "m1",
  label: "Machine",
  serverVersion: "0.1.15",
  phase: "online",
  error: null,
  lastSeenAt: null,
  host: null,
  threads: new Map(threads.map((entry) => [entry.id, entry])),
  projects: new Map([["p1", { id: "p1", title: "Project" }]]),
});

const request = (kind: string) => ({ kind, createdAt: "2026-12-11T09:00:00.000Z" });

test("a pending request outranks the run state", () => {
  const running = { status: "running", activityRunStatus: "running" } as const;
  assert.equal(deriveStatus(thread({ ...running, pendingRuntimeRequest: request("command") }), null), "approval");
  assert.equal(deriveStatus(thread({ ...running, pendingRuntimeRequest: request("user_input") }), null), "input");
  assert.equal(deriveStatus(thread({ ...running, pendingRuntimeRequest: request("auth_refresh") }), null), "working");
});

test("run states map to working, waiting, limited and failed", () => {
  assert.equal(deriveStatus(thread({ status: "queued" }), null), "working");
  assert.equal(deriveStatus(thread({ status: "running", blockedOnThreadWait: true }), null), "waiting");
  assert.equal(deriveStatus(thread({ status: "failed", lastErrorClass: "usage_limit" }), null), "limited");
  assert.equal(deriveStatus(thread({ status: "failed" }), null), "failed");
  assert.equal(deriveStatus(thread({ status: "completed" }), null), "ready");
});

test("a failure opened since it happened reads as ready", () => {
  const failed = thread({ status: "failed", latestRunCompletedAt: "2026-12-11T10:00:00.000Z" });
  assert.equal(deriveStatus({ ...failed, lastVisitedAt: "2026-12-11T11:00:00.000Z" }, null), "ready");
  assert.equal(deriveStatus({ ...failed, lastVisitedAt: "2026-12-11T09:00:00.000Z" }, null), "failed");
});

test("background work the agent waits on parks an idle thread as waiting", () => {
  assert.equal(deriveStatus(thread({ pendingBackgroundTasks: [{ kind: "subagent" }] }), null), "waiting");
  assert.equal(deriveStatus(thread({ pendingBackgroundTasks: [{ kind: "command" }] }), null), "ready");
  assert.equal(deriveStatus(thread({ pendingBackgroundTasks: [{ kind: "command", awaited: true }] }), null), "waiting");
});

test("unread needs a completion newer than the last visit", () => {
  const done = thread({ status: "completed", latestRunCompletedAt: "2026-12-11T10:00:00.000Z" });
  assert.equal(hasUnseenCompletion({ ...done, lastVisitedAt: "2026-12-11T09:00:00.000Z" }), true);
  assert.equal(hasUnseenCompletion({ ...done, lastVisitedAt: "2026-12-11T11:00:00.000Z" }), false);
  assert.equal(hasUnseenCompletion(done), false);
});

test("a subagent's request surfaces on its listed root, separate from completed work", () => {
  const root = thread({ id: "root", status: "running", activityRunStatus: "running" });
  const child = thread({
    id: "child",
    lineage: { parentThreadId: "root", relationshipToParent: "subagent", rootThreadId: "root" },
    pendingRuntimeRequest: request("command"),
  });
  const quiet = thread({ id: "quiet", status: "completed" });
  const summary = summarizeMachine(machine([root, child, quiet]), Date.parse("2026-12-11T12:00:00.000Z"));

  assert.deepEqual(summary.threads.map((entry) => [entry.id, entry.status]), [["root", "approval"]]);
  assert.deepEqual(summary.completed, [{ title: quiet.title, project: "Project", since: quiet.updatedAt }]);
  assert.deepEqual(summary.counts, { attention: 1, working: 0, unread: 0 });
  assert.equal(summary.threads[0]?.project, "Project");
});

test("recent results use the latest successful run, newest first, without duplicating unread work", () => {
  const now = Date.parse("2026-12-11T12:00:00Z");
  const rows = [
    thread({ id: "old", title: "Old", latestRunCompletedAt: "2026-12-11T08:00:00Z" }),
    thread({ id: "seen", title: "Seen", lastVisitedAt: "2026-12-11T11:00:00Z" }),
    thread({ id: "unread", lastVisitedAt: "2026-12-11T09:00:00Z" }),
    thread({ id: "settled", title: "Filed", settledAt: "2026-12-11T11:30:00Z", latestRunCompletedAt: "2026-12-11T11:00:00Z" }),
    thread({ id: "snoozed", snoozedUntil: "2026-12-12T12:00:00Z" }),
    thread({ id: "failed", status: "failed", lastVisitedAt: "2026-12-11T11:00:00Z" }),
    thread({ id: "cancelled", status: "cancelled" }),
    thread({ id: "rolled-back", status: "rolled_back", lastVisitedAt: "2026-12-11T09:00:00Z" }),
    thread({ id: "deleted", deletedAt: "2026-12-11T11:00:00Z" }),
    thread({ id: "archived", archivedAt: "2026-12-11T11:00:00Z" }),
    thread({ id: "resumed", activityRunStatus: "running" }),
    thread({ id: "no-run", latestRunId: null }),
  ];
  const summary = summarizeMachine(machine(rows), now);
  assert.deepEqual(summary.completed.map(t => t.title), ["Filed", "Seen", "Old"]);
  assert.deepEqual(summary.threads.map(t => t.id), ["resumed", "unread"]);
  assert.deepEqual(summary.counts, { working: 1, attention: 0, unread: 1 });
});

test("completion history is bounded and drops a thread when work resumes", () => {
  const now = Date.parse("2026-12-11T12:00:00Z");
  const rows = machine(Array.from({ length: 30 }, (_, i) => thread({
    id: String(i), title: String(i), latestRunCompletedAt: new Date(now - i * 60000).toISOString(),
  })));
  const before = summarizeMachine(rows, now);
  assert.equal(before.completed.length, 16);
  assert.equal(before.completed.at(-1)?.title, "15");
  rows.threads.set("0", thread({ id: "0", title: "0", status: "running" }));
  const after = summarizeMachine(rows, now);
  assert.equal(after.threads[0]?.title, "0");
  assert.equal(after.completed[0]?.title, "1");
  assert.equal(after.completed.at(-1)?.title, "16");
});

test("a project-refresh snapshot keeps the threads from the full snapshot", () => {
  const rows = { threads: new Map<string, ThreadShell>(), projects: new Map() };
  const project = { id: "p1", title: "Project" };
  applyShellItem(rows, { kind: "snapshot", snapshot: { threads: [thread()], projects: [project] } });
  applyShellItem(rows, {
    kind: "snapshot",
    snapshot: { threads: [], projects: [{ id: "p1", title: "Renamed" }] },
    resolvedRepositoryIdentityRoots: ["/repo"],
  });
  assert.deepEqual([...rows.threads.keys()], ["t1"]);
  assert.equal(rows.projects.get("p1")?.title, "Renamed");

  applyShellItem(rows, { kind: "snapshot", snapshot: { threads: [], projects: [] } });
  assert.equal(rows.threads.size, 0);
});

test("a settled thread's old failure is not a call for attention, but its open question is", () => {
  const settled = { settledAt: "2026-12-11T10:05:00.000Z" };
  const failed = thread({ id: "failed", status: "failed", lastError: "x".repeat(300), ...settled });
  const asking = thread({ id: "asking", pendingRuntimeRequest: request("user_input"), ...settled });
  const fresh = thread({ id: "fresh", status: "failed", lastError: "boom\nstack" });
  const summary = summarizeMachine(machine([failed, asking, fresh]), Date.parse("2026-12-11T12:00:00.000Z"));

  assert.deepEqual(summary.threads.map((entry) => entry.id).sort(), ["asking", "fresh"]);
  assert.equal(summary.counts.attention, 2);
  assert.equal(summary.threads.find((entry) => entry.id === "fresh")?.error, "boom");
});
