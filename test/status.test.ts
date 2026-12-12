import assert from "node:assert/strict";
import { test } from "node:test";

import { History, SAMPLE_INTERVAL_MS } from "../src/history.ts";
import { isVisibleOnWall, OFFLINE_HIDE_MS, summarizeFleet, summarizeMachine } from "../src/summary.ts";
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
  environmentId: "env1",
  label: "Machine",
  serverVersion: "0.1.15",
  phase: "online",
  error: null,
  lastSeenAt: null,
  offlineSince: null,
  host: null,
  threads: new Map(threads.map((entry) => [entry.id, entry])),
  projects: new Map([["p1", { id: "p1", title: "Project" }]]),
});

const request = (kind: string) => ({ kind, createdAt: "2026-12-11T09:00:00.000Z" });

test("a pending request outranks the run state", () => {
  const running = { status: "running", activityRunStatus: "running" } as const;
  assert.equal(deriveStatus(thread({ ...running, pendingRuntimeRequest: request("command") })), "approval");
  assert.equal(deriveStatus(thread({ ...running, pendingRuntimeRequest: request("user_input") })), "input");
  assert.equal(deriveStatus(thread({ ...running, pendingRuntimeRequest: request("auth_refresh") })), "working");
});

test("run states map to working, waiting, limited and failed", () => {
  assert.equal(deriveStatus(thread({ status: "queued", latestRunId: null })), "working");
  assert.equal(deriveStatus(thread({ status: "running", blockedOnThreadWait: true })), "waiting");
  assert.equal(deriveStatus(thread({ status: "failed", lastErrorClass: "usage_limit" })), "limited");
  assert.equal(deriveStatus(thread({ status: "failed" })), "failed");
  assert.equal(deriveStatus(thread({ status: "completed" })), "ready");
});

test("a failure opened since it happened reads as ready", () => {
  const failed = thread({ status: "failed", latestRunCompletedAt: "2026-12-11T10:00:00.000Z" });
  assert.equal(deriveStatus({ ...failed, lastVisitedAt: "2026-12-11T11:00:00.000Z" }), "ready");
  assert.equal(deriveStatus({ ...failed, lastVisitedAt: "2026-12-11T09:00:00.000Z" }), "failed");
});

test("background work the agent waits on parks an idle thread as waiting", () => {
  assert.equal(deriveStatus(thread({ pendingBackgroundTasks: [{ kind: "subagent" }] })), "waiting");
  assert.equal(deriveStatus(thread({ pendingBackgroundTasks: [{ kind: "command" }] })), "ready");
  assert.equal(deriveStatus(thread({ pendingBackgroundTasks: [{ kind: "command", awaited: true }] })), "waiting");
});

test("unread needs a completion newer than the last visit", () => {
  const done = thread({ status: "completed", latestRunCompletedAt: "2026-12-11T10:00:00.000Z" });
  assert.equal(hasUnseenCompletion({ ...done, lastVisitedAt: "2026-12-11T09:00:00.000Z" }), true);
  assert.equal(hasUnseenCompletion({ ...done, lastVisitedAt: "2026-12-11T11:00:00.000Z" }), false);
  assert.equal(hasUnseenCompletion(done), false);
});

test("a subagent's request leads once, without masking its parent's activity", () => {
  const root = thread({ id: "root", status: "running", activityRunStatus: "running" });
  const child = thread({
    id: "child",
    providerInstanceId: "codex",
    lineage: { parentThreadId: "root", relationshipToParent: "subagent", rootThreadId: "root" },
    pendingRuntimeRequest: request("command"),
  });
  const quiet = thread({ id: "quiet", status: "completed" });
  const summary = summarizeMachine(machine([root, child, quiet]), Date.parse("2026-12-11T12:00:00.000Z"));

  assert.deepEqual(summary.threads.map((entry) => [entry.id, entry.status]), [["child", "approval"], ["root", "working"]]);
  assert.deepEqual(summary.completed, [{ title: quiet.title, project: "Project", provider: quiet.providerInstanceId, since: quiet.updatedAt }]);
  assert.deepEqual(summary.counts, { attention: 1, working: 1, unread: 0 });
  assert.equal(summary.threads[0]?.project, "Project");
  assert.deepEqual(summary.threads.map(t => t.provider), ["codex", "claudeAgent"]);
});

function subagent(id: string, parent: string, overrides: Partial<ThreadShell> = {}) {
  return thread({
    id, title: id, status: "running",
    lineage: { parentThreadId: parent, relationshipToParent: "subagent", rootThreadId: parent },
    ...overrides,
  });
}

test("T3's two five-agent badges produce ten children, including agents without threads", () => {
  const rows = ["first", "second"].flatMap((id, index) => {
    const children = Array.from({ length: index ? 3 : 5 }, (_, n) => subagent(id + n, id));
    const tasks = Array.from({ length: 5 }, (_, n) => ({
      kind: "subagent", taskId: String(n), description: "private prompt",
      ...(children[n] && { childThreadId: children[n].id }),
    }));
    return [thread({ id, runningSubagentCount: 5, pendingBackgroundTasks: tasks }), ...children];
  });
  const summary = summarizeMachine(machine(rows), Date.now());
  assert.equal(summary.counts.working, 12);
  assert.deepEqual(summary.threads.map(t => t.parentId ?? t.id), [
    ...Array(6).fill("first"), ...Array(6).fill("second"),
  ]);
  assert.equal(new Set(summary.threads.map(t => t.id)).size, 12);
  for (const id of ["first", "second"]) {
    assert.equal(summary.threads.find(t => t.id === id)?.subagents, 5);
    assert.equal(summary.threads.filter(t => t.parentId === id).length, 5);
  }
  assert.deepEqual(summary.threads.filter(t => t.since === null).map(t => t.title), ["Subagent 4", "Subagent 5"]);
  assert.ok(summary.threads.filter(t => t.since === null).every(t => !t.provider));
  assert.equal(JSON.stringify(summary).includes("private prompt"), false);
});

test("a five-agent badge spans two local workers and three remote workers without duplicates", () => {
  const parent = thread({ id: "root", title: "Parent", runningSubagentCount: 5 });
  const source = machine([parent, subagent("local1", "root"), subagent("local2", "root")]);
  const delegatedFrom = { environmentId: "env1", threadId: "root", title: "Earlier title" };
  const delegate = (id: string) => thread({ id, delegatedFrom, status: "running", providerInstanceId: "codex" });
  const host = { ...machine([delegate("one"), delegate("two")]), id: "m2", environmentId: "env2" };
  const other = { ...machine([delegate("three")]), id: "m3", environmentId: "env3" };
  const summaries = summarizeFleet([host, source, other], Date.now());
  assert.deepEqual(summaries.map(m => m.counts.working), [2, 3, 1]);
  assert.deepEqual(summaries[1]!.threads.map(t => t.id), ["root", "local1", "local2"]);
  assert.equal(summaries[1]!.threads[0]?.subagents, 5);
  assert.equal(summaries[1]!.threads[0]?.localSubagents, 2);
  assert.equal(summaries[2]!.threads[0]?.delegatedBy?.localSubagents, 1);
  assert.equal(summaries[2]!.threads[0]?.delegatedBy?.subagents, 5);
  assert.deepEqual(summaries[0]!.threads[0]?.delegatedBy, { group: 1, machine: "Machine", title: "Parent", provider: "claudeAgent", localSubagents: 2, subagents: 5 });
  assert.equal(summaries[0]!.threads[0]?.provider, "codex");
  const history = new History();
  history.record(summaries[1]!, 0);
  assert.deepEqual(history.series.working, [3]);
  const hostHistory = new History();
  hostHistory.record(summaries[0]!, 0);
  assert.deepEqual(hostHistory.series.working, [2]);
});

test("all five delegates on another host show 5/5 there and 0/5 on the source", () => {
  const source = machine([thread({ id: "root", status: "running" }), subagent("failed", "root", { status: "failed" })]);
  const delegatedFrom = { environmentId: "env1", threadId: "root", title: "Parent" };
  const children = Array.from({ length: 5 }, (_, i) => thread({ id: String(i), delegatedFrom, status: "running" }));
  const host = { ...machine(children), id: "m2", environmentId: "env2" };
  const summaries = summarizeFleet([source, host], Date.now());
  const parent = summaries[0]!.threads.find(t => t.id === "root")!;
  assert.deepEqual([parent.localSubagents, parent.subagents], [0, 5]);
  assert.equal(summaries[0]!.counts.attention, 1);
  assert.equal(summaries[1]!.counts.working, 5);
  for (const child of summaries[1]!.threads) {
    assert.deepEqual([child.delegatedBy?.localSubagents, child.delegatedBy?.subagents], [5, 5]);
  }
});

test("same-named parents on different machines get distinct headings on their shared host", () => {
  const delegate = (id: string, environmentId: string) => thread({
    id, status: "running", delegatedFrom: { environmentId, threadId: "root", title: "Build" },
  });
  const host = machine([delegate("one", "a"), delegate("two", "b"), delegate("three", "a")]);
  const summary = summarizeFleet([host], Date.now())[0]!;
  assert.deepEqual(summary.threads.map(row => row.delegatedBy?.group), [1, 2, 1]);
  assert.equal(summary.counts.working, 3);
});

test("remote approvals and nested children stay on the host and only match the originating environment", () => {
  const root = thread({ id: "root", runningSubagentCount: 1 });
  const source = machine([root]);
  const unrelated = { ...machine([root]), id: "m2", environmentId: "env2" };
  const delegatedFrom = { environmentId: "env1", threadId: "root", title: "Parent" };
  const remote = thread({ id: "remote", delegatedFrom, pendingRuntimeRequest: request("command"), runningSubagentCount: 1 });
  const host = { ...machine([remote, subagent("local", "remote")]), id: "m3", environmentId: "env3" };
  const fleet = summarizeFleet([source, unrelated, host], Date.now());
  assert.deepEqual(fleet.map(m => m.counts.attention), [0, 0, 1]);
  assert.deepEqual(fleet.map(m => m.counts.working), [1, 2, 1]);
  assert.deepEqual(fleet[2]!.threads.map(t => t.id), ["remote", "local"]);
  assert.equal(fleet[2]!.threads[0]?.status, "approval");
  assert.equal(fleet[0]!.threads[0]?.localSubagents, 0);
  assert.equal(fleet[2]!.threads[0]?.delegatedBy?.subagents, 1);
  assert.equal(fleet[2]!.threads[0]?.localSubagents, 1);
  const orphan = summarizeFleet([host], Date.now())[0]!;
  assert.deepEqual(orphan.threads[0]?.delegatedBy, { group: 1, machine: null, title: "Parent", provider: "", localSubagents: 1, subagents: 1 });

  host.threads.clear();
  host.threads.set("remote", thread({ id: "remote", delegatedFrom }));
  const finished = summarizeFleet([source, host], Date.now());
  assert.equal(finished[1]!.threads.length, 0);
  assert.equal(finished[0]!.threads.length, 2);
});

test("subagents follow their direct parent and retire with their shell or badge", () => {
  const root = thread({ id: "root", status: "running", runningSubagentCount: 1 });
  const child = subagent("child", "root", { runningSubagentCount: 2 });
  const nested = subagent("nested", "child", { latestRunId: null, activityRunStatus: "preparing" });
  const rows = machine([root, child, nested, subagent("archived", "child", { archivedAt: root.updatedAt }),
    subagent("finished", "child", { status: "completed", lastVisitedAt: "2025-01-01T00:00:00Z" })]);
  const summary = summarizeMachine(rows, Date.now());
  assert.equal(summary.counts.working, 4);
  assert.equal(summary.threads.find(t => t.id === "nested")?.status, "preparing");
  assert.equal(summary.threads.filter(t => t.parentId === "child").length, 2);
  assert.deepEqual(summary.completed, []);
  rows.threads.delete("nested");
  rows.threads.set("child", { ...child, runningSubagentCount: 0, pendingBackgroundTasks: [{ kind: "subagent" }] });
  assert.equal(summarizeMachine(rows, Date.now()).counts.working, 2);
});

test("older servers' task lists deduplicate by task and child without counting commands", () => {
  const tasks = [
    { kind: "subagent", taskId: "a" },
    { kind: "subagent", taskId: "a", childThreadId: "child" },
    { kind: "subagent", taskId: "alias", childThreadId: "child" },
    { kind: "subagent", taskId: "b" },
    { kind: "command" }, { kind: "monitor" },
  ];
  const rows = machine([thread({ pendingBackgroundTasks: tasks }), subagent("child", "t1")]);
  const summary = summarizeMachine(rows, Date.now());
  assert.equal(summary.counts.working, 3);
  assert.equal(summary.threads.find(t => t.id === "t1")?.subagents, 2);
});

test("large counts without individual shells stay accurate without flooding the wall", () => {
  const rows = machine([thread({ runningSubagentCount: 1000 })]);
  const summary = summarizeMachine(rows, Date.now());
  assert.equal(summary.counts.working, 1001);
  assert.equal(summary.threads.length, 2);
  assert.equal(summary.threads[1]?.groupSize, 1000);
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

test("graph windows follow elapsed time, mark downtime and bound long trends", () => {
  const history = new History();
  const working = summarizeMachine(machine([thread({ status: "running" })]), 0);
  history.record(working, 0);
  history.record(working, 120000);
  assert.deepEqual(history.series.working, [1, null, 1]);
  history.record(working, 3800000);
  assert.deepEqual(history.series.t, [3800000]);
  const day = new History();
  for (let i = 0; i <= 5760; i++) day.record(working, i * SAMPLE_INTERVAL_MS, 1440);
  assert.ok(day.series.t.length <= 241);
  assert.equal(day.series.t.at(-1), 86400000);
  assert.ok(day.series.t[0]! <= 360000);
});

test("offline machines stay on the wall for five minutes, then disappear", () => {
  const droppedAt = 1_000_000;
  const offline = { phase: "offline" as const, lastSeenAt: droppedAt - 10_000, offlineSince: droppedAt };
  assert.equal(isVisibleOnWall(offline, droppedAt), true);
  assert.equal(isVisibleOnWall(offline, droppedAt + OFFLINE_HIDE_MS - 1), true);
  assert.equal(isVisibleOnWall(offline, droppedAt + OFFLINE_HIDE_MS), false);
  assert.equal(isVisibleOnWall({ phase: "offline", lastSeenAt: droppedAt, offlineSince: null }, droppedAt + OFFLINE_HIDE_MS), false);
  for (const phase of ["online", "connecting", "unauthorized", "incompatible"] as const) {
    assert.equal(isVisibleOnWall({ phase, lastSeenAt: droppedAt, offlineSince: droppedAt }, droppedAt + OFFLINE_HIDE_MS * 10), true);
  }
});
