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
  for (const view of [overview, machine, display]) view.hidden = view !== section;
  error.textContent = notice.textContent = "";
  machine.reset();
  window.scrollTo(0, 0);
}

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

function render() {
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
  if (!displays.length) displays.push(node("p", "Open Fleetboard on a TV or tablet, then scan its QR code with your phone."));
  $("#displays").replaceChildren(...displays);
}

function report(err) {
  if (err.status === 401) location.replace("/link.html?manage");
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

function editMachine(item) {
  show(machine);
  machine.dataset.id = item?.id ?? "";
  machine.querySelector("h1").textContent = item ? "Edit machine" : "Add machine";
  machine.elements.url.value = item?.url ?? "";
  machine.elements.url.readOnly = !!item;
  machine.elements.name.value = item?.name ?? "";
  machine.elements.token.required = !item;
  $("#token-label").textContent = item ? "Replace token (optional)" : "Read token";
  machine.querySelector("details").open = false;
  machine.querySelector("[type=submit]").textContent = item ? "Save changes" : "Add machine";
  machine.querySelector(".danger").hidden = !item;
}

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
    if (theme.thumbnail) label.append(preview(theme.id));
    label.append(radio, theme.id);
    return label;
  });
  $("#themes").replaceChildren(...choices);
}

async function save(form, action) {
  const id = form.dataset.id;
  const destructive = action === "remove" || action === "unlink";
  const payload = destructive ? { id } : { ...Object.fromEntries(new FormData(form)), id };
  const submit = form.querySelector("[type=submit]");
  const original = submit.textContent;
  for (const button of form.querySelectorAll("button")) button.disabled = true;
  submit.textContent = payload.token ? "Checking…" : "Saving…";
  error.textContent = "";
  try {
    await api("manage/" + form.id + "s/" + action, payload);
    show(overview);
    await refresh();
    notice.textContent = { add: "Machine added", remove: "Machine removed", edit: "Changes saved", unlink: "Display unlinked" }[action];
    clearTimeout(dismissId);
    dismissId = setTimeout(() => notice.textContent = "", 3200);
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
    if (form === display && confirm("Unlink this display and return it to the QR code?")) save(form, "unlink");
  };
}
$("#add").onclick = () => editMachine();
$("#logout").onclick = async () => {
  try {
    await api("logout", {});
    location.replace("/link.html?manage");
  } catch (err) {
    report(err);
  }
};
document.addEventListener("visibilitychange", refresh);
refresh();
