import { api } from "./api.js";

const $ = selector => document.querySelector(selector);
const machine = $("#machine");
const display = $("#display");
const overview = $("#overview");
const error = $("[role=alert]");
const notice = $("[role=status]");
let data;
let refreshId;
let dismissId;
let loading = false;

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function show(section) {
  hidePreview();
  for (const view of [overview, machine, display]) view.hidden = view !== section;
  $("#manual-copy").hidden = true;
  error.textContent = notice.textContent = "";
  machine.reset();
  window.scrollTo(0, 0);
}

function notify(message) {
  notice.textContent = message;
  clearTimeout(dismissId);
  dismissId = setTimeout(() => notice.textContent = "", 3200);
}

async function copyText(text, select) {
  notice.textContent = "";
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // LAN hubs served over HTTP may only support copying selected text.
    select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    }
  }
}

$("#copy-wall").onclick = async () => {
  const url = $("#wall").href;
  const manual = $("#manual-copy");
  const copied = await copyText(url, () => {
    const input = manual.querySelector("input");
    input.value = url;
    manual.hidden = false;
    input.focus();
    input.select();
  });
  if (!copied) return;
  manual.hidden = true;
  $("#copy-wall").focus();
  notify("Wall URL copied");
};

async function copyBlock(element) {
  const copied = await copyText(element.textContent, () => getSelection().selectAllChildren(element));
  if (copied) getSelection().removeAllRanges();
  return copied;
}

const copyCommand = $("#copy-command");
let resetCommand;
copyCommand.onclick = async () => {
  const copied = await copyBlock($("#token-command"));
  clearTimeout(resetCommand);
  copyCommand.textContent = copied ? "Copied!" : "Copy manually";
  resetCommand = setTimeout(() => copyCommand.textContent = "Copy command", 2500);
};

$("#guide-url").textContent = $("#theme-guide").href;
$("#copy-prompt").onclick = async () => {
  const copied = await copyBlock($("#theme-prompt"));
  notify(copied ? "Prompt copied" : "Copy the selected prompt manually");
};

function preview(id) {
  const image = node("img");
  image.alt = "";
  image.src = "/themes/" + id + "/thumb.png";
  return image;
}

function row(name, detail, open) {
  const button = node("button", "", "row");
  const label = node("span");
  label.append(node("b", name), node("small", detail));
  button.append(label);
  button.onclick = open;
  return button;
}

const historyForm = $("#history");
const period = $("#history-minutes");
const savePeriod = historyForm.querySelector("button");

function renderHistory(keepSelection = false) {
  if (!period.options.length) {
    for (const minutes of data.historyOptions) {
      const label = minutes < 60 ? minutes + " minutes" : minutes === 60 ? "1 hour" : minutes / 60 + " hours";
      period.add(new Option(label, minutes));
    }
    historyForm.hidden = false;
  }
  // An overview refresh must not overwrite a choice the owner is still editing.
  if (!keepSelection) period.value = data.historyMinutes;
  const minutes = Number(period.value);
  savePeriod.disabled = period.disabled || minutes === data.historyMinutes;
  $("#history-change").textContent = minutes < data.historyMinutes ? "Saving removes older readings immediately."
    : minutes > data.historyMinutes ? "The extra history will fill in over time." : "";
  $("#history-warning").hidden = !data.historyWriteFailed;
}

period.onchange = () => renderHistory(true);
historyForm.onsubmit = async event => {
  event.preventDefault();
  period.disabled = savePeriod.disabled = true;
  error.textContent = "";
  try {
    const result = await api("manage/history", { minutes: Number(period.value) });
    Object.assign(data, result);
    notify("Graph history saved");
  } catch (err) {
    report(err);
  } finally {
    period.disabled = false;
    renderHistory();
  }
};

function render() {
  renderHistory(!savePeriod.disabled || period.disabled);
  const machines = data.machines.map(item => {
    const button = row(item.label, item.url, () => editMachine(item));
    const phase = { online: "Online", offline: "Offline", connecting: "Connecting",
      unauthorized: "Token rejected", incompatible: "Incompatible version" }[item.phase];
    button.firstChild.append(node("span", phase, "phase " + item.phase));
    if (item.reason) button.firstChild.append(node("small", item.reason));
    return button;
  });
  if (!machines.length) machines.push(node("p", "Add a T3 Code machine to see its load and the agents that need you."));
  $("#machines").replaceChildren(...machines);

  const displays = data.displays.map(item => {
    const minutes = Math.max(0, Math.floor((Date.now() - item.lastSeen) / 60000));
    const seen = minutes === 0 ? "just now" : minutes < 60 ? minutes + " min ago" : new Date(item.lastSeen).toLocaleString();
    const button = row(item.name, item.theme + " · Seen " + seen, () => editDisplay(item));
    if (data.themes.find(t => t.id === item.theme)?.thumbnail) button.prepend(preview(item.theme));
    return button;
  });
  if (!displays.length) displays.push(node("p", "Open the wall on a phone, tablet or computer and sign in. For a TV, scan the QR code shown by the TV app."));
  $("#displays").replaceChildren(...displays);
}

function report(err) {
  if (err.status === 401) location.replace("/link?manage");
  else error.textContent = err.status ? err.message : "Cannot reach the hub. Check your connection.";
}

async function refresh() {
  clearTimeout(refreshId);
  if (!loading && !overview.hidden && !document.hidden) {
    loading = true;
    try {
      const result = await api("manage");
      if (overview.hidden) return;
      data = result;
      error.textContent = "";
      render();
    } catch (err) {
      report(err);
    } finally {
      loading = false;
      refreshId = setTimeout(refresh, 10000);
    }
  }
}

const address = machine.elements.url;
const port = $("#port");

function splitAddress() {
  const value = address.value.trim();
  let url;
  try {
    url = new URL(value.includes("://") ? value : "http://" + value);
  } catch {}
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    address.setCustomValidity("Enter a hostname, IP address or HTTP or HTTPS URL.");
    return;
  }

  // URL.port drops explicit :80 and :443. Keep those choices when splitting a pasted URL.
  const parts = value.match(/^((?:https?:\/\/)?[^/?#]+?):(\d+)(\/.*)?$/i);
  if (parts) {
    address.value = parts[1] + (parts[3] ?? "");
    port.value = parts[2];
    port.setCustomValidity("");
  }
  return url;
}

address.oninput = event => {
  address.setCustomValidity("");
  if (event.inputType === "insertFromPaste") splitAddress();
};
address.onchange = splitAddress;
port.oninput = () => port.setCustomValidity("");

function editMachine(item) {
  show(machine);
  machine.dataset.id = item?.id ?? "";
  machine.querySelector("h1").textContent = item ? "Edit machine" : "Add machine";
  address.value = item?.url ?? "";
  address.readOnly = !!item;
  address.setCustomValidity("");
  port.setCustomValidity("");
  $("#port-field").hidden = !!item;
  machine.elements.name.value = item?.name ?? "";
  machine.elements.token.required = !item;
  $("#token-label").textContent = item ? "Replace token (optional)" : "Read token";
  machine.querySelector("details").open = true;
  machine.querySelector("[type=submit]").textContent = item ? "Save changes" : "Add machine";
  machine.querySelector(".danger").hidden = !item;
}

const popup = $("#theme-preview");
const desktop = matchMedia("(min-width: 800px) and (hover: hover) and (pointer: fine)");
let previewTimer;

function hidePreview() {
  clearTimeout(previewTimer);
  popup.hidden = true;
}

function showPreview(label, image) {
  hidePreview();
  if (!desktop.matches || !image.naturalWidth) return;
  previewTimer = setTimeout(() => {
    const tile = label.getBoundingClientRect();
    const grid = $("#themes").getBoundingClientRect();
    const viewport = document.documentElement.clientWidth;
    const right = viewport - tile.right;
    const gap = 16;
    const width = Math.min(480, Math.max(tile.left, right) - 2 * gap, (innerHeight - 2 * gap) * 16 / 9);
    const height = width * 9 / 16;
    const left = right >= tile.left
      ? Math.min(grid.right + gap, viewport - gap - width)
      : Math.max(gap, grid.left - gap - width);
    const top = Math.max(gap, Math.min(tile.top + (tile.height - height) / 2, innerHeight - height - gap));
    popup.src = image.src;
    Object.assign(popup.style, { width: width + "px", height: height + "px", left: left + "px", top: top + "px" });
    popup.hidden = false;
  }, 180);
}

addEventListener("scroll", hidePreview);
addEventListener("resize", hidePreview);
addEventListener("keydown", event => { if (event.key === "Escape") hidePreview(); });

function editDisplay(item) {
  show(display);
  display.dataset.id = item.id;
  display.elements.name.value = item.name;
  display.elements.primary.replaceChildren(new Option("Equal sizes", ""),
    ...data.machines.map(m => new Option(m.label, m.id, false, m.id === item.primary)));
  const choices = data.themes.map(theme => {
    const label = node("label");
    const radio = node("input");
    radio.type = "radio";
    radio.name = "theme";
    radio.value = theme.id;
    radio.required = true;
    radio.checked = theme.id === item.theme;
    if (radio.checked) label.className = "selected";
    radio.onchange = () => {
      $("#themes .selected")?.classList.remove("selected");
      label.className = "selected";
    };
    if (theme.thumbnail) {
      const image = preview(theme.id);
      label.append(image);
      label.onmouseenter = () => showPreview(label, image);
      radio.onfocus = () => { if (radio.matches(":focus-visible")) showPreview(label, image); };
      label.onmouseleave = label.onpointerdown = radio.onblur = hidePreview;
    }
    label.append(radio, theme.id);
    return label;
  });
  $("#themes").replaceChildren(...choices);
}

async function save(form, action) {
  const id = form.dataset.id;
  const destructive = action === "remove" || action === "unlink";
  const payload = destructive ? { id } : { ...Object.fromEntries(new FormData(form)), id };
  if (form === machine && action === "add") {
    const url = splitAddress();
    const number = port.value.trim();
    if (number && (!/^\d{1,5}$/.test(number) || +number < 1 || +number > 65535)) {
      port.setCustomValidity("Enter a port from 1 to 65535.");
    }
    if (!form.reportValidity() || !url) return;
    url.port = number;
    payload.url = url.href;
  }
  const submit = form.querySelector("[type=submit]");
  const original = submit.textContent;
  for (const button of form.querySelectorAll("button")) button.disabled = true;
  submit.textContent = payload.token ? "Checking…" : "Saving…";
  error.textContent = "";
  try {
    await api("manage/" + form.id + "s/" + action, payload);
    show(overview);
    await refresh();
    notify({ add: "Machine added", remove: "Machine removed", edit: "Changes saved", unlink: "Display unlinked" }[action]);
  } catch (err) {
    report(err);
  } finally {
    submit.textContent = original;
    for (const button of form.querySelectorAll("button")) button.disabled = false;
  }
}

for (const form of [machine, display]) {
  form.onsubmit = event => {
    event.preventDefault();
    save(form, form.dataset.id ? "edit" : "add");
  };
  form.querySelector(".cancel").onclick = () => { show(overview); refresh(); };
  form.querySelector(".danger").onclick = () => {
    if (form === machine && confirm("Remove this machine from every display?")) save(form, "remove");
    if (form === display && confirm("Unlink this display? It will need to be linked again to show the wall.")) save(form, "unlink");
  };
}
$("#add").onclick = () => editMachine();
$("#logout").onclick = async () => {
  try {
    await api("logout", {});
    location.replace("/link?manage");
  } catch (err) {
    report(err);
  }
};
document.addEventListener("visibilitychange", refresh);
refresh();
