// Made-up machines for working on the display without a hub: `/?demo`. The page labels the
// result "Demo data". Values are seeded, so two loads draw the same picture.

const MINUTE = 60000;
const SAMPLES = 240;
const STEP = 15000;

function random(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function history(now, seed, { cpu, memory, working, offlineForMinutes = 0 }) {
  const next = random(seed);
  const series = { t: [], cpu: [], memory: [], working: [] };
  let cpuNow = cpu;
  let memoryNow = memory;
  let workingNow = working;
  for (let index = 0; index < SAMPLES; index += 1) {
    const at = now - (SAMPLES - 1 - index) * STEP;
    cpuNow = Math.min(100, Math.max(1, cpuNow + (next() - 0.5) * 14 + (cpu - cpuNow) * 0.08));
    memoryNow = Math.min(99, Math.max(5, memoryNow + (next() - 0.5) * 2 + (memory - memoryNow) * 0.05));
    if (next() < 0.04) workingNow = Math.max(0, Math.min(working + 2, workingNow + (next() < 0.5 ? -1 : 1)));
    const down = now - at < offlineForMinutes * MINUTE;
    series.t.push(at);
    series.cpu.push(down ? null : Math.round(cpuNow));
    series.memory.push(down ? null : Math.round(memoryNow));
    series.working.push(down ? null : workingNow);
  }
  return series;
}

const ago = (now, minutes) => new Date(now - minutes * MINUTE).toISOString();

function thread(now, id, title, status, minutes, extra = {}) {
  const attention = ["approval", "input", "request", "failed", "limited"].includes(status);
  return {
    id,
    title,
    project: "storefront",
    status,
    attention,
    unread: false,
    provider: "codex",
    model: "gpt-6.2-sol",
    branch: `t3/${id}`,
    since: ago(now, minutes),
    subagents: 0,
    error: null,
    ...extra,
  };
}

function recent(now, project, titles) {
  const minutes = [12, 28, 43, 65, 96, 135];
  const providers = ["codex", "claudeAgent", "antigravity", "cursor", "pi", "opencode"];
  return titles.map((title, i) => ({ title, project, provider: providers[i], since: ago(now, minutes[i]) }));
}

function machine(now, id, name, phase, load, threads, series, extra = {}) {
  const last = (key) => series[key].slice().reverse().find((value) => value != null);
  return {
    id,
    name,
    phase,
    error: null,
    serverVersion: "0.1.15",
    lastSeenAt: now - 2000,
    load: {
      sampledAt: now,
      cpuPercent: last("cpu"),
      memoryUsedPercent: last("memory"),
      ...load,
    },
    counts: {
      attention: threads.filter((entry) => entry.attention).length,
      working: threads.filter((entry) => ["preparing", "working", "waiting"].includes(entry.status)).length,
      unread: threads.filter((entry) => entry.unread).length,
    },
    threads,
    completed: [],
    history: series,
    ...extra,
  };
}

export function demoState(now, count = 4) {
  const base = baseMachines(now);
  // More than four: repeat the three that are online under new names.
  const machines = Array.from({ length: count }, (_, index) => {
    if (index < base.length) return base[index];
    const copy = base[index % 3];
    return { ...copy, id: `${copy.id}-${index + 1}`, name: `Build box ${index + 1}` };
  });
  return { generatedAt: now, machines };
}

function baseMachines(now) {
  return [
    machine(
      now,
      "dev",
      "Dev server",
      "online",
      {
        cpuCount: 32,
        memoryAvailableGb: 27.4,
        memoryTotalGb: 128,
        disks: [
          { name: "System", freeGb: 212, totalGb: 960, usedPercent: 78 },
          { name: "/data", freeGb: 61.5, totalGb: 1920, usedPercent: 97 },
        ],
      },
      [
        thread(now, "payments-retry", "Approve migration: add retry columns to payments table", "approval", 14, { provider: "claudeAgent", model: "claude-opus-5-5" }),
        thread(now, "search-facets", "Which facet order should the search sidebar use?", "input", 52, { project: "catalog" }),
        thread(now, "checkout-a11y", "Checkout accessibility pass: focus order and live regions", "working", 31),
        thread(now, "image-cdn", "Move product images to the CDN resizer", "working", 22, { provider: "antigravity", model: "gemini-4-neon" }),
        thread(now, "flaky-cart", "Stabilise the flaky cart integration tests", "working", 9),
        thread(now, "inventory-sync", "Inventory sync: batch writes and backoff", "working", 6, { project: "warehouse" }),
        thread(now, "tax-rules", "Review tax rule engine refactor", "waiting", 4, { provider: "claudeAgent", model: "claude-opus-5-5" }),
        thread(now, "email-templates", "Port order emails to the new template system", "preparing", 1),
      ],
      history(now, 11, { cpu: 82, memory: 79, working: 5 }),
      { completed: recent(now, "storefront", [
        "Fix keyboard navigation in search", "Reduce checkout latency", "Refresh staging fixtures",
        "Add retry tests", "Review translations", "Repair product image links",
      ]) },
    ),
    machine(
      now,
      "mini",
      "Mac mini",
      "online",
      {
        cpuCount: 10,
        memoryAvailableGb: 6.9,
        memoryTotalGb: 17.2,
        disks: [
          { name: "SSD", freeGb: 1518, totalGb: 2000, usedPercent: 24 },
          { name: "System", freeGb: 121.6, totalGb: 245.1, usedPercent: 50 },
        ],
      },
      [
        thread(now, "ios-widgets", "iOS widget: order status timeline", "working", 18, { project: "mobile" }),
        thread(now, "push-copy", "Rewrite push notification copy for delivery updates", "working", 11, { project: "mobile", provider: "claudeAgent", model: "claude-fable-5-2" }),
        thread(now, "release-notes", "Draft release notes for 4.12", "ready", 3, { project: "mobile", unread: true }),
      ],
      history(now, 23, { cpu: 34, memory: 58, working: 2 }),
      { completed: recent(now, "mobile", [
        "Fix the order status widget", "Update the release checklist", "Test offline sign-in",
        "Refresh app screenshots", "Check notification settings", "Run tablet smoke tests",
      ]) },
    ),
    machine(
      now,
      "workstation",
      "Workstation",
      "online",
      {
        cpuCount: 24,
        memoryAvailableGb: 41.2,
        memoryTotalGb: 64,
        disks: [{ name: "C:", freeGb: 388, totalGb: 1000, usedPercent: 61 }],
      },
      [
        thread(now, "ml-eval", "Nightly recommendation model evaluation", "failed", 47, {
          project: "recs",
          error: "Provider returned 529: overloaded, retries exhausted",
        }),
        thread(now, "feature-store", "Backfill feature store partitions for November", "working", 73, { project: "recs" }),
      ],
      history(now, 37, { cpu: 12, memory: 36, working: 1 }),
      { completed: recent(now, "recs", [
        "Rebuild the product index", "Validate training data", "Compare model scores",
        "Export weekly report", "Update ranking weights", "Run feature checks",
      ]) },
    ),
    machine(
      now,
      "laptop",
      "Laptop",
      "offline",
      {
        cpuCount: 12,
        memoryAvailableGb: 9.8,
        memoryTotalGb: 36,
        disks: [{ name: "System", freeGb: 402, totalGb: 994, usedPercent: 60 }],
      },
      [thread(now, "docs-search", "Docs search: synonyms and typo tolerance", "working", 64, { project: "docs" })],
      history(now, 51, { cpu: 21, memory: 71, working: 1, offlineForMinutes: 3 }),
      { error: "could not reach the machine (ETIMEDOUT)", lastSeenAt: now - 3 * MINUTE, offlineSince: now - 3 * MINUTE },
    ),
  ];
}
