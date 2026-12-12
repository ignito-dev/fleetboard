import { api } from "./api.js";

const login = document.querySelector("#signin");
const approve = document.querySelector("#approve");
const error = document.querySelector("[role=alert]");
const code = location.hash.slice(1);
approve.elements.code.value = code;
const managing = new URLSearchParams(location.search).has("manage");
let setup = false;

async function init() {
  try {
    const status = await api("link/status");
    setup = status.setup;
    if (setup) {
      login.querySelector("h1").textContent = "Set up Fleetboard";
      login.elements.code.parentElement.hidden = false;
      login.elements.code.required = true;
      login.elements.password.autocomplete = "new-password";
      login.elements.password.minLength = 10;
      login.elements.password.placeholder = "At least 10 characters";
      login.querySelector("button").textContent = "Create owner password";
    }
    if (managing && status.owner) return location.replace("/manage.html");
    login.hidden = status.owner;
    approve.hidden = !status.owner;
  } catch {
    error.textContent = "Cannot reach the hub. Connect to the same network as the display and reload.";
  }
}

for (const form of [login, approve]) {
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const button = form.querySelector("button");
    button.disabled = true;
    error.textContent = "";
    try {
      const data = Object.fromEntries(new FormData(form));
      data.code = data.code.trim().toUpperCase();
      if (form === login) {
        await api(setup ? "setup" : "session", data);
        login.reset();
        if (managing || (setup && !code)) return location.replace("/manage.html");
        login.hidden = true;
        approve.hidden = false;
      } else {
        await api("link/approve", data);
        history.replaceState(null, "", location.pathname);
        approve.hidden = true;
        document.querySelector("#done").hidden = false;
      }
    } catch (err) {
      if (form === approve && err.status === 401) {
        approve.hidden = true;
        login.hidden = false;
      }
      error.textContent = err.status ? err.message : "Cannot reach the hub. Check your connection.";
    } finally {
      button.disabled = false;
    }
  });
}
init();
