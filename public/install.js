/** Offer the wall on phones and tablets, including iPads that request desktop sites. */
export function offerInstall(onDismiss) {
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(navigator.userAgent) && !/\bTV\b|AFT|Silk\/|SmartTV/i.test(navigator.userAgent);
  if (!apple && !android) return;
  if (navigator.standalone || matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches) return;
  const key = "fleetboard.installDismissed";
  try {
    if (localStorage.getItem(key)) return;
  } catch { /* Private browsing can block storage. */ }

  const banner = document.getElementById("install");
  const action = document.getElementById("install-action");
  const help = document.getElementById("install-help");
  const shortcut = android && !window.isSecureContext;
  document.getElementById(apple ? "install-apple" : "install-android").hidden = false;
  document.getElementById("install-http").hidden = !shortcut;
  if (shortcut) action.querySelector("span").textContent = "Add to Home screen";
  banner.hidden = false;
  document.body.classList.add("installable");

  let prompt;
  function capture(event) {
    event.preventDefault();
    prompt = event;
  }
  function dismiss() {
    if (banner.hidden) return;
    removeEventListener("beforeinstallprompt", capture);
    prompt = null;
    banner.hidden = true;
    document.body.classList.remove("installable");
    if (help.open) help.close();
    try { localStorage.setItem(key, "1"); } catch { /* Dismiss for this visit. */ }
    onDismiss();
  }
  if (android) {
    addEventListener("beforeinstallprompt", capture);
    addEventListener("appinstalled", dismiss, { once: true });
  }
  document.getElementById("install-dismiss").onclick = dismiss;
  action.onclick = async () => {
    if (!prompt) return help.showModal();
    // Chrome's prompt is single-use and must be invoked from the tap itself.
    const current = prompt;
    prompt = null;
    try {
      await current.prompt();
      if ((await current.userChoice).outcome === "accepted") dismiss();
    } catch {
      if (!banner.hidden) help.showModal();
    }
  };
}
