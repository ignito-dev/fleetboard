// The wall display. It reads the hub's summary every few seconds and redraws only the
// cards whose content changed. `?demo` shows made-up machines instead, for layout work,
// and `?demo=7` shows that many.

import { api, timeoutSignal } from "/api.js";
import { offerInstall } from "/install.js";
import { planLayout, remoteThreadPage, threadPage } from "/layout.js";

// Chromium 69 on Tizen 5.5 predates replaceChildren, including in custom themes.
if (!Element.prototype.replaceChildren) {
  Element.prototype.replaceChildren = function (...children) {
    this.textContent = "";
    this.append(...children);
  };
}

const POLL_MS = 5000;
const FETCH_TIMEOUT_MS = 4000;
const SVG_NS = "http://www.w3.org/2000/svg";
const query = new URLSearchParams(location.search);
const demo = query.has("demo");
const tv = query.has("tv");

/** A display setting: `?name=value` sets it and this device remembers it; `?name=` clears it. */
function setting(name) {
  const key = `fleetboard.${name}`;
  try {
    if (query.has(name)) {
      const value = query.get(name).trim();
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
      return value;
    }
    return localStorage.getItem(key) || "";
  } catch {
    return query.get(name) || "";
  }
}

// The machine to show larger than the rest, by name or id. Empty for an even grid.
const localPrimary = setting("primary");
// A phone or an upright tablet shows one column that scrolls: see the end of wall.css.
const stacked = matchMedia("(max-width: 720px), (orientation: portrait)");

const STATES = {
  approval: { label: "Approval", tone: "warning" },
  input: { label: "Input", tone: "warning" },
  request: { label: "Request", tone: "warning" },
  failed: { label: "Failed", tone: "error" },
  limited: { label: "Limit hit", tone: "error" },
  preparing: { label: "Starting", tone: "success" },
  working: { label: "Working", tone: "success" },
  waiting: { label: "Waiting", tone: "muted" },
  ready: { label: "Done", tone: "info" },
};

const PHASES = {
  connecting: "Connecting",
  offline: "Offline",
  unauthorized: "Token rejected",
  incompatible: "Incompatible version",
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgEl(tag, attributes) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

function span(ms) {
  if (!Number.isFinite(ms)) return "";
  const minutes = Math.max(0, Math.round(ms / 60000));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return `${Math.floor(minutes / 1440)}d`;
}

// Whole numbers from 10 GB up: the tenths only matter when little is left.
const gb = (value) => (value >= 10 ? Math.round(value) : value);
const plural = (count, one, many) => (count === 1 ? one : many);

// ---- Trend line ----

function sparkline(history, key, options = {}) {
  const box = el("div", "spark");
  const times = history ? history.t : [];
  const values = history ? history[key] : [];
  if (times.length < 2 || values.every((value) => value == null)) {
    box.append(el("div", "spark-empty", "Collecting…"));
    return box;
  }

  const start = times[0];
  const range = times[times.length - 1] - start || 1;
  const top = options.max != null ? options.max : Math.max(4, ...values.map((value) => value || 0)) + 1;
  const x = (index) => +(((times[index] - start) / range) * 100).toFixed(2);
  // Keep even a diamond-shaped end marker inside the shortest plots at both extremes.
  const y = (value) => +(16 + (1 - Math.min(value, top) / top) * 68).toFixed(2);

  let line = "";
  let area = "";
  let open = false;
  let lastX = 0;
  let end = null;
  values.forEach((value, index) => {
    if (value == null) {
      if (open) area += `L${lastX} 100Z`;
      open = false;
      end = null;
      return;
    }
    const px = x(index);
    const py = y(value);
    if (!open) {
      line += `M${px} ${py}`;
      area += `M${px} 100L${px} ${py}`;
      open = true;
    } else if (options.step) {
      line += `H${px}V${py}`;
      area += `H${px}V${py}`;
    } else {
      line += `L${px} ${py}`;
      area += `L${px} ${py}`;
    }
    lastX = px;
    end = { px, py };
  });
  if (open) area += `L${lastX} 100Z`;

  const plot = el("div", "spark-plot");
  const svg = svgEl("svg", { viewBox: "0 0 100 100", preserveAspectRatio: "none", "aria-hidden": "true" });
  svg.append(
    svgEl("path", { class: "spark-area", d: area }),
    svgEl("path", { class: "spark-line", d: line, "vector-effect": "non-scaling-stroke" }),
  );
  plot.append(svg);
  if (end) {
    const marker = el("span", "spark-end");
    marker.style.left = `${end.px}%`;
    marker.style.top = `${end.py}%`;
    plot.append(marker);
  }
  box.append(plot);
  return box;
}

// ---- Tiles ----

function tile(label, detail, value, unit, trend) {
  const node = el("div", "tile");
  const top = el("div", "tile-top");
  top.append(el("span", "", label), el("span", "", detail));
  const figure = el("div", "tile-value", value);
  if (unit) figure.append(el("small", "", unit));
  node.append(top, figure, trend);
  return node;
}

function storageTile(load) {
  const node = el("div", "tile");
  const top = el("div", "tile-top");
  top.append(el("span", "", "Storage"), el("span", "", ""));
  const list = el("div", "volumes");
  const disks = load ? load.disks : [];
  const fullest = Math.max(-1, ...disks.map((disk) => disk.usedPercent));
  for (const disk of disks.slice(0, 3)) {
    // A short card shows only the fullest disk.
    const row = el("div", disk.usedPercent === fullest ? "fullest" : "");
    const head = el("div", "volume-top");
    head.append(el("span", "", disk.name), el("span", "", `${gb(disk.freeGb)} GB free`));
    const meter = el("div", "meter");
    if (disk.usedPercent >= 97) meter.dataset.tone = "error";
    else if (disk.usedPercent >= 90) meter.dataset.tone = "warning";
    meter.setAttribute("role", "img");
    meter.setAttribute("aria-label", `${disk.name}: ${disk.usedPercent}% used`);
    const fill = el("i");
    fill.style.width = `${disk.usedPercent}%`;
    meter.append(fill);
    row.append(head, meter);
    list.append(row);
  }
  if (disks.length > 3) list.append(el("div", "volume-note", `+${disks.length - 3} more`));
  if (disks.length === 0) list.append(el("div", "volume-note", "No data yet"));
  // A compact card has no room for the meters, so it shows how full the fullest disk is.
  const worst = el("div", "tile-value disk-worst", fullest < 0 ? "–" : String(fullest));
  if (fullest >= 0) worst.append(el("small", "", "% full"));
  if (fullest >= 97) worst.dataset.tone = "error";
  else if (fullest >= 90) worst.dataset.tone = "warning";
  node.append(top, worst, list);
  return node;
}

function tiles(machine) {
  const { load, history, counts } = machine;
  const row = el("div", "tiles");
  row.append(
    tile(
      "CPU",
      load ? `${load.cpuCount} cores` : "",
      load ? String(load.cpuPercent) : "–",
      load ? "%" : "",
      sparkline(history, "cpu", { max: 100 }),
    ),
    tile(
      "Memory",
      load ? `${gb(load.memoryAvailableGb)} GB free` : "",
      load ? String(load.memoryUsedPercent) : "–",
      load ? "%" : "",
      sparkline(history, "memory", { max: 100 }),
    ),
    tile(
      "Workers",
      "",
      String(counts.working),
      "",
      sparkline(history, "working", { step: true }),
    ),
    storageTile(load),
  );
  return row;
}

// ---- Threads ----

// Use the thread's own provider. A model can be served by several different agents.
const PROVIDERS = new Map([
  ["codex", "Codex"], ["claudeAgent", "Claude"], ["antigravity", "Antigravity"],
  ["cursor", "Cursor"], ["grok", "Grok"], ["kiro", "Kiro"], ["opencode", "OpenCode"],
  ["pi", "Pi"], ["muse", "Muse"], ["fx", "fx"], ["acpRegistry", "ACP"], ["openrouter", "OpenRouter"],
]);

function providerIcon(provider) {
  const name = PROVIDERS.get(provider) || "Unknown provider";
  const logo = el("span", "provider");
  logo.title = name;
  logo.setAttribute("role", "img");
  logo.setAttribute("aria-label", name);
  if (provider === "antigravity") {
    const image = el("img");
    image.alt = "";
    image.src = "/vendor/antigravity.png";
    logo.append(image);
  } else {
    const id = PROVIDERS.has(provider) ? provider : "unknown";
    const svg = svgEl("svg", { "aria-hidden": "true" });
    svg.append(svgEl("use", { href: "/vendor/providers.svg#" + id }));
    logo.append(svg);
  }
  return logo;
}

function threadTitle(thread) {
  const title = el("div", "title");
  if (thread.parentId || thread.delegatedBy) {
    const arrow = svgEl("svg", { viewBox: "0 0 20 20", "aria-label": "Subagent", role: "img" });
    arrow.append(svgEl("path", { d: "M3 3v9h13m-5-5 5 5-5 5" }));
    title.append(arrow);
  }
  title.append(providerIcon(thread.provider));
  if (thread.subagents) {
    const badge = el("span", "subagents");
    const local = thread.localSubagents == null ? thread.subagents : thread.localSubagents;
    badge.title = local + " of " + thread.subagents + " " +
      plural(thread.subagents, "subagent", "subagents") + " on this machine";
    badge.setAttribute("aria-label", badge.title);
    const bot = svgEl("svg", { viewBox: "0 0 20 20", "aria-hidden": "true" });
    bot.append(svgEl("rect", { x: 3, y: 6, width: 14, height: 11, rx: 2 }),
      svgEl("path", { d: "M10 6V2H7M1 10v3m18-3v3M7 10v3m6-3v3" }));
    badge.append(bot, local + "/" + thread.subagents);
    title.append(badge);
  }
  title.append(thread.title);
  return title;
}

function threadRow(thread, now, completed = false, parent, inlineOrigin = false) {
  const heading = thread.heading;
  const state = heading ? { label: "Parent", tone: "muted" }
    : completed ? { label: "Done", tone: "muted" } : (STATES[thread.status] || STATES.working);
  const row = el("li", "thread");
  row.dataset.tone = state.tone;
  if (completed) row.dataset.completed = "";
  if (heading) row.dataset.parent = "";

  const label = el("div", "state");
  const dot = el("span", "dot");
  dot.dataset.tone = state.tone;
  label.append(dot, el("span", "", state.label));

  // On one line there is room for the error or the context, not both; the error matters more.
  const origin = heading || (inlineOrigin && thread.delegatedBy);
  const context = origin
    ? [origin.machine ? "From " + origin.machine : "Remote", !heading && origin.title]
    : [parent ? parent.title : thread.project, thread.model, thread.branch];
  const meta = thread.error || context.filter(Boolean).join(" · ");
  row.append(
    label,
    threadTitle(heading || thread),
    el("div", "meta", meta),
    el("div", "age", span(now - Date.parse(thread.since || ""))),
  );
  return row;
}

function threadRows(machine, visible, now, inlineOrigin = false) {
  const byId = new Map(machine.threads.map(thread => [thread.id, thread]));
  return visible.map(thread => threadRow(thread, now, false, byId.get(thread.parentId), inlineOrigin));
}

/** Measure whole rows in the current theme. A page label only uses leftover space. */
function fitThreads(list, machine, previous, now, generatedAt) {
  if (stacked.matches || !list.clientHeight || list.scrollHeight <= list.clientHeight + 1) return null;
  const rows = [...list.children];
  const bottom = list.getBoundingClientRect().bottom - parseFloat(getComputedStyle(list).paddingBottom);
  const overflow = rows.findIndex(row => row.getBoundingClientRect().bottom > bottom + 0.5);
  if (overflow < 0) return null;
  const capacity = Math.max(1, overflow);
  let rotation;
  if (list.querySelector("[data-parent]")) {
    rotation = remoteThreadPage(machine.threads, capacity, previous, now);
    list.replaceChildren(...threadRows(machine, rotation.visible, generatedAt, capacity === 1));
  } else {
    rotation = threadPage(rows, machine.counts.attention, capacity, previous, now);
    list.replaceChildren(...rotation.visible);
  }
  const { pages, page, nextAt } = rotation;
  const marker = el("li", "more", `Page ${page + 1} of ${pages}`);
  list.append(marker);
  if (list.scrollHeight > list.clientHeight + 1) marker.remove();
  return { page, nextAt };
}

/** The first row measures the theme's spacing. Only build as many more as can fit. */
function fillCompleted(list, completed, now) {
  const first = threadRow(completed[0], now, true);
  list.append(first);
  const { bottom, height } = first.getBoundingClientRect();
  const space = list.getBoundingClientRect().bottom - parseFloat(getComputedStyle(list).paddingBottom) - bottom;
  if (!height || space < 0) return first.remove();
  const count = Math.min(completed.length, 1 + Math.floor(space / height));
  for (let i = 1; i < count; i++) list.append(threadRow(completed[i], now, true));
  // Some themes skip the first row's border, so later rows can be slightly taller.
  while (list.lastElementChild !== first && list.scrollHeight > list.clientHeight + 1) {
    list.lastElementChild.remove();
  }
}

// ---- Card ----

function alertOf(machine) {
  if (machine.phase !== "online" && machine.phase !== "connecting") return "down";
  const waiting = machine.threads.filter((thread) => thread.attention);
  if (waiting.some((thread) => thread.status === "failed" || thread.status === "limited")) {
    return "failed";
  }
  if (waiting.length > 0) return "attention";
  return machine.counts.working > 0 ? "working" : null;
}

function chip(count, label, tone) {
  const node = el("span", "chip");
  if (tone) node.dataset.tone = tone;
  node.append(el("b", "", String(count)), document.createTextNode(` ${label}`));
  return node;
}

function card(machine, now, place, completed) {
  const node = el("section", "card");
  node.style.gridColumn = place.column;
  node.style.gridRow = place.row;
  // A smaller share of the screen shows less: see the card sizes in wall.css. In one
  // scrolling column every card has the full width and its own height, so none is small.
  if (!stacked.matches) {
    if (place.width < 0.3) node.dataset.w = "compact";
    else if (place.width < 0.4) node.dataset.w = "narrow";
    if (place.height < 0.4) node.dataset.h = "short";
  }
  const alert = alertOf(machine);
  const live = machine.phase === "online";
  // A rejected token or a version mismatch needs someone; a machine that is merely off
  // does not, so it is never shown in red.
  const blocked = machine.phase === "unauthorized" || machine.phase === "incompatible";
  if (alert) node.dataset.alert = alert;
  if (!live) node.dataset.stale = "";
  // 12s is a whole number of both ring cycles (4s and 3s).
  node.style.setProperty("--phase", `-${Date.now() % 12000}ms`);

  const head = el("div", "card-head");
  const dot = el("span", "dot");
  dot.dataset.tone = live ? "success" : blocked ? "error" : "muted";
  const name = el("div", "name");
  name.append(dot, el("h2", "", machine.name));
  head.append(name);

  const chips = el("div", "chips");
  if (live) {
    const { attention, working, unread } = machine.counts;
    if (attention > 0) {
      chips.append(chip(attention, plural(attention, "needs attention", "need attention"), alert === "failed" ? "error" : "warning"));
    }
    chips.append(chip(working, "working"));
    if (unread > 0) chips.append(chip(unread, "done, unread"));
  } else {
    const label = el("span", "chip", PHASES[machine.phase] || machine.phase);
    if (machine.lastSeenAt) label.append(el("span", "seen", `· last seen ${span(now - machine.lastSeenAt)} ago`));
    if (blocked) label.dataset.tone = "error";
    chips.append(label);
  }
  head.append(chips);

  const list = el("ul", "threads");
  const visible = machine.threads.some(thread => thread.delegatedBy)
    ? remoteThreadPage(machine.threads, Infinity, null, now).visible
    : machine.threads;
  list.append(...threadRows(machine, visible, now));
  let body = list;
  if (!live && machine.error && machine.threads.length === 0) {
    body = el("div", "note", machine.error);
    if (blocked) body.dataset.tone = "error";
  } else if (!list.childElementCount && !completed.length) {
    body = el("div", "note", live ? "All quiet. Nothing running or waiting." : "");
  }

  node.append(head, tiles(machine), body);
  return node;
}

// ---- Summary bar ----

function summary(state, hubDownSince) {
  const now = state ? state.generatedAt : Date.now();
  const machines = state ? state.machines : [];
  const configured = state && typeof state.configuredMachines === "number" ? state.configuredMachines : machines.length;
  const online = machines.filter((machine) => machine.phase === "online");
  const attention = online.reduce((sum, machine) => sum + machine.counts.attention, 0);
  const working = online.reduce((sum, machine) => sum + machine.counts.working, 0);
  const failed = online.some((machine) => alertOf(machine) === "failed");

  const stat = (className, figure, label) => {
    const node = el("span", className);
    node.append(el("b", "", String(figure)), document.createTextNode(` ${label}`));
    return node;
  };
  let hero;
  if (attention > 0) {
    hero = stat("hero", attention, plural(attention, "thread needs attention", "threads need attention"));
    hero.dataset.tone = failed ? "error" : "warning";
  } else if (machines.length > 0) {
    hero = el("span", "hero", "All clear");
  } else {
    hero = el("span", "hero", configured > 0 ? "All machines offline" : "No machines yet");
  }
  const parts = [
    hero,
    stat("fact", working, "working"),
    stat("fact", `${online.length} of ${machines.length || configured}`, "machines online"),
  ];

  const longest = Math.max(0, ...machines.map((machine) => {
    const times = machine.history ? machine.history.t : [];
    return times.length > 1 ? times[times.length - 1] - times[0] : 0;
  }));
  parts.push(el("span", "spacer"));
  if (longest > 0) {
    const windowMinutes = state.historyMinutes || 60;
    const full = longest >= (windowMinutes - Math.max(0.5, windowMinutes / 240)) * 60000;
    const duration = full ? windowMinutes : Math.max(1, Math.round(longest / 60000));
    const label = duration === 60 ? "hour" : duration % 60 === 0 ? duration / 60 + "h" : span(duration * 60000);
    parts.push(el("span", "fact", "Trends: last " + label));
  }
  if (demo) parts.push(el("span", "badge", "Demo data"));
  if (hubDownSince) {
    const badge = el("span", "badge", `Hub not answering for ${span(Date.now() - hubDownSince)}`);
    badge.dataset.tone = "error";
    parts.push(badge);
  }
  const clock = new Date(hubDownSince ? Date.now() : now);
  parts.push(el("span", "clock", clock.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })));

  document.getElementById("summary").replaceChildren(...parts);
}

// ---- Loop ----

const drawn = new Map();

function render(state, hubDownSince, now = performance.now()) {
  summary(state, hubDownSince);
  if (!state) return;

  const root = document.getElementById("machines");
  const count = state.machines.length;
  const savedPrimary = state.display && state.display.primary;
  const primaryMachine = query.has("primary") || savedPrimary == null ? localPrimary : savedPrimary;
  const primary = primaryMachine
    ? state.machines.findIndex((machine) => machine.id === primaryMachine || machine.name.toLowerCase() === primaryMachine.toLowerCase())
    : -1;
  const plan = planLayout(count, primary);
  root.style.gridTemplateColumns = plan.columns;
  const configured = typeof state.configuredMachines === "number" ? state.configuredMachines : count;
  const emptyKind = count ? "" : configured > 0 ? "offline" : "none";
  const emptyMessage = root.querySelector(".empty");
  if (emptyMessage && emptyMessage.dataset.kind !== emptyKind) emptyMessage.remove();
  if (!count && !root.querySelector(".empty")) {
    const empty = el("div", "empty");
    empty.dataset.kind = emptyKind;
    if (emptyKind === "offline") {
      empty.append(
        el("p", "", "All configured machines are offline."),
        el("p", "", "They will reappear automatically when they come back online."),
      );
    } else {
      empty.append(
        el("p", "", "Open " + location.host + "/manage on your phone to add a machine."),
        el("p", "", "To see the display with made-up machines, add ?demo to this page's address."),
      );
    }
    root.append(empty);
  }

  // Ages are shown to the minute, so a card also redraws when the minute turns.
  const minute = Math.floor(state.generatedAt / 60000);
  const size = `${innerWidth}x${innerHeight}`;
  const seen = new Set();
  const fresh = [];
  state.machines.forEach((machine, index) => {
    seen.add(machine.id);
    const place = plan.cards[index];
    const key = `${JSON.stringify(machine)}|${minute}|${size}|${JSON.stringify(place)}`;
    const previous = drawn.get(machine.id);
    if (previous && previous.key === key && previous.node.isConnected && (!previous.rotation || now < previous.rotation.nextAt)) return;
    const completed = !stacked.matches && machine.phase === "online" ? machine.completed || [] : [];
    const node = card(machine, state.generatedAt, place, completed);
    if (previous && previous.node.isConnected) previous.node.replaceWith(node);
    else root.insertBefore(node, root.children[index] || null);
    const entry = { key, node, rotation: previous && previous.rotation };
    drawn.set(machine.id, entry);
    fresh.push([entry, machine, completed]);
  });
  // Fit the lists only once every card is in place: a card's height depends on the others.
  for (const [entry, machine, completed] of fresh) {
    const list = entry.node.querySelector(".threads");
    entry.rotation = list ? fitThreads(list, machine, entry.rotation, now, state.generatedAt) : null;
    if (list && completed.length && !entry.rotation) {
      fillCompleted(list, completed, state.generatedAt);
    }
  }
  for (const [id, entry] of drawn) {
    if (seen.has(id)) continue;
    entry.node.remove();
    drawn.delete(id);
  }
}

async function load() {
  if (demo) return (await import("/demo.js")).demoState(Date.now(), Number(query.get("demo")) || 4);
  const response = await fetch("/api/state", { signal: timeoutSignal(FETCH_TIMEOUT_MS) });
  if (!response.ok) throw Object.assign(new Error("Hub unavailable"), { status: response.status });
  return response.json();
}

let latest = null;
let hubDownSince = null;

function stylesheet(url) {
  return new Promise(resolve => {
    const sheet = el("link");
    sheet.rel = "stylesheet";
    sheet.href = url;
    sheet.onload = () => resolve(true);
    sheet.onerror = () => resolve(false);
    document.head.append(sheet);
  });
}

async function linkDisplay(message = "") {
  await stylesheet("/account.css");
  document.getElementById("summary").remove();
  if (tv) return pairTV(message);

  document.documentElement.classList.add("wall-signin");
  const main = document.getElementById("display-signin").content.firstElementChild.cloneNode(true);
  const form = main.querySelector("form");
  const button = form.querySelector("button");
  const error = main.querySelector("[role=alert]");
  error.textContent = message;
  document.getElementById("machines").replaceWith(main);
  form.onsubmit = async event => {
    event.preventDefault();
    button.disabled = true;
    error.textContent = "";
    try {
      await api("link/password", { name: form.elements.name.value, password: form.elements.password.value });
      form.reset();
      location.reload();
    } catch (err) {
      error.textContent = err.status ? err.message : "Cannot reach the hub. Check your connection.";
      button.disabled = false;
      if (err.status === 401) form.elements.password.select();
    }
  };
  const status = await api("link/status").catch(() => null);
  if (status && (status.owner || status.linked)) return location.reload();
  if (status && status.setup) {
    main.querySelector("h1").textContent = "Set up Fleetboard";
    form.replaceWith(el("p", "", "Use the setup code from the hub terminal to create your owner password first."));
    const setup = main.querySelector("a");
    setup.className = "button";
    setup.textContent = "Set up Fleetboard";
  }
}

function pairTV(message) {
  document.body.classList.add("pair");
  const main = el("main");
  const info = el("div");
  const address = el("a", "", location.host + "/link");
  address.href = "/link";
  const note = el("p", "", message);
  const qr = el("img");
  qr.alt = "Scan to link this screen";
  qr.hidden = true;
  const text = el("strong");
  info.append(el("span", "brand", "Fleetboard"), el("h1", "", "Link this display"),
    el("p", "", "Scan with your phone on the same network. Or open this address and enter the code."),
    address, el("p"), text, note);
  main.append(info, qr);
  document.getElementById("machines").replaceWith(main);
  let activeCode = "";
  async function showQR(code) {
    try {
      const { default: qrcode } = await import("/vendor/qr.js");
      if (activeCode !== code) return;
      const matrix = qrcode(0, "M");
      matrix.addData(address.href + "#" + code);
      matrix.make();
      qr.src = matrix.createDataURL(10);
      qr.hidden = false;
    } catch {
      // The manual code still works if this TV cannot render the QR image.
      qr.hidden = true;
    }
  }
  qr.onerror = () => { qr.hidden = true; };
  async function check() {
    try {
      if (activeCode) {
        const status = await api("link/status");
        if (status.linked || status.owner) return location.reload();
        if (!status.pending) activeCode = "";
      }
      if (!activeCode) {
        qr.hidden = true;
        text.textContent = "";
        const { code, linked } = await api("link/start", {});
        if (linked) return location.reload();
        text.textContent = code.slice(0, 4) + " " + code.slice(4);
        activeCode = code;
        void showQR(code);
      }
      note.textContent = message || "Codes renew every 10 minutes.";
    } catch (error) {
      note.textContent = error.status ? error.message : "Waiting for the hub to reconnect…";
    }
    setTimeout(check, 1500);
  }
  check();
}

const DEFAULT_THEME = "split-pane";
let started = false;
let activeTheme;
const localTheme = setting("theme");
async function tick() {
  try {
    latest = await load();
    hubDownSince = null;
  } catch (error) {
    if (error.status === 401) {
      // A theme can own the entire screen. Discard it and all its state on revocation.
      if (started) return location.reload();
      return linkDisplay();
    }
    if (!hubDownSince) hubDownSince = Date.now();
  }
  const savedTheme = latest && latest.display && latest.display.theme;
  const theme = (query.has("theme") || savedTheme == null ? localTheme : savedTheme) || DEFAULT_THEME;
  if (started && activeTheme !== theme) return location.reload();
  if (latest && !started) {
    started = true;
    activeTheme = theme;
    if (theme && theme !== "default" && /^[a-z0-9-]+$/.test(theme) &&
        await stylesheet("/themes/" + theme + "/theme.css")) {
      document.documentElement.dataset.theme = theme;
      import("/themes/" + theme + "/theme.js").catch(() => {});
    }
    addEventListener("resize", () => render(latest, hubDownSince));
    render(latest, hubDownSince);
    if (document.fonts) document.fonts.ready.then(() => {
      drawn.clear();
      document.getElementById("machines").replaceChildren();
      render(latest, hubDownSince);
    });
  } else {
    render(latest, hubDownSince);
  }
  setTimeout(tick, POLL_MS);
}

async function start() {
  if (tv && query.has("samsung")) {
    addEventListener("keydown", event => {
      if (event.keyCode === 10009 || event.keyCode === 27 || event.keyCode === 13) {
        event.preventDefault();
        history.back();
      }
    });
  }
  if (!demo && !tv) offerInstall(() => {
    if (!started) return;
    drawn.clear();
    document.getElementById("machines").replaceChildren();
    render(latest, hubDownSince);
  });
  if (!demo && location.hash.startsWith("#link=")) {
    const token = location.hash.slice(6);
    history.replaceState(null, "", location.pathname + location.search);
    try {
      await api("link/redeem", { token });
    } catch (error) {
      return linkDisplay(error.message);
    }
  }
  tick();
}
start();
