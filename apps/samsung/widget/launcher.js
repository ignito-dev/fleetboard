// The launcher stays local to the widget. Navigate at top level so linking
// uses the hub's normal first-party cookies, including after a TV restart.
(function () {
  "use strict";
  const byId = id => document.getElementById(id);
  const address = byId("address");
  const connect = byId("open");
  const search = byId("search");
  const manual = byId("manual");
  const forget = byId("forget");
  const key = "fleetboard.hub";
  let saved = localStorage.getItem(key);
  let candidate;
  let attempt = 0;
  let timer;

  function origin(value) {
    try {
      const url = new URL(value.includes("://") ? value : "http://" + value);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
          url.search || url.hash || url.pathname !== "/" || url.port === "0") return "";
      return url.origin;
    } catch { return ""; }
  }

  function panel(title, message, hub, typing) {
    attempt++;
    clearTimeout(timer);
    timer = null;
    candidate = hub || null;
    byId("title").textContent = title;
    byId("message").textContent = message;
    address.hidden = !typing;
    manual.hidden = search.hidden = !!typing;
    connect.hidden = !hub && !typing;
    connect.textContent = typing ? "Connect" : "Open wall";
    forget.hidden = !saved || !!typing;
    (typing ? address : hub ? connect : search).focus();
  }

  function settings() {
    panel("Hub settings", saved || "Find a hub or enter its address.", saved);
  }

  async function locate(base) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    try {
      const result = await fetch(base + "/.well-known/fleetboard", {
        credentials: "omit", cache: "no-store", redirect: "error", signal: controller.signal
      });
      if (!result.ok) return "";
      const data = await result.json();
      if (data.fleetboard !== 1 || !Number.isInteger(data.port) || data.port < 1 || data.port > 65535) return "";
      if (base !== "http://fleetboard.local:18787") return base;
      if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(data.address)) return "";
      return origin("http://" + data.address + ":" + data.port);
    } catch { return ""; }
    finally { clearTimeout(timeout); }
  }

  async function find() {
    panel("Finding your hub", "Looking on your local network…");
    search.hidden = true;
    manual.focus();
    const id = attempt;
    const hint = origin(window.installHub || "");
    const found = await locate("http://fleetboard.local:18787") || (hint && await locate(hint));
    if (id !== attempt) return;
    if (found) panel("Hub found", "Check the address before connecting.\n" + found, found);
    else panel("No hub found", "Check the network or enter the address shown by Fleetboard.");
  }

  async function open(hub, reconnect) {
    if (!hub) {
      byId("message").textContent = "Enter an HTTP or HTTPS address with its port.";
      address.focus();
      return;
    }
    panel("Connecting", hub);
    const id = attempt;
    if (!await locate(hub)) {
      if (id !== attempt) return;
      panel("Hub unavailable", hub + (reconnect ? "\nRetrying in 10 seconds…" : "\nCheck the address and hub version."), hub);
      if (reconnect) timer = setTimeout(() => open(hub, true), 10000);
      return;
    }
    if (id !== attempt) return;
    saved = hub;
    localStorage.setItem(key, saved);
    sessionStorage.setItem("wallOpened", "1");
    location.assign(hub + "/?tv&samsung");
  }

  manual.onclick = function () {
    address.value = saved || window.installHub || "";
    panel("Hub address", "Use the address shown in the Fleetboard terminal.", null, true);
  };
  search.onclick = find;
  connect.onclick = () => open(address.hidden ? candidate : origin(address.value.trim()), false);
  document.querySelector("form").onsubmit = event => { event.preventDefault(); connect.click(); };
  forget.onclick = function () {
    saved = null;
    localStorage.removeItem(key);
    address.value = "";
    find();
  };
  document.addEventListener("keydown", event => {
    const code = event.keyCode;
    if (code === 10009 || code === 27) {
      event.preventDefault();
      if (!address.hidden || candidate !== saved || timer) settings();
      else if (window.tizen) tizen.application.getCurrentApplication().exit();
      return;
    }
    if (code === 65376 || (code === 13 && document.activeElement === address)) {
      event.preventDefault();
      connect.focus();
    } else if (code === 38 || code === 40) {
      event.preventDefault();
      const items = Array.from(document.querySelectorAll("input,button")).filter(el => !el.hidden);
      const index = items.indexOf(document.activeElement);
      items[(index + (code === 38 ? -1 : 1) + items.length) % items.length].focus();
    }
  });
  addEventListener("pageshow", function () {
    if (sessionStorage.getItem("wallOpened")) {
      sessionStorage.removeItem("wallOpened");
      settings();
    } else if (saved) open(saved, true);
    else find();
  });
}());
