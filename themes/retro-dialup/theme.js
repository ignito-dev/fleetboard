const query = new URLSearchParams(location.search);
const urgent = '.card[data-alert="attention"], .card[data-alert="failed"]';

const assistant = `
  <p class="balloon"></p>
  <svg viewBox="0 0 148 176" aria-hidden="true">
    <ellipse cx="76" cy="158" rx="64" ry="9" fill="#00132b" opacity=".3"/>
    <g stroke="#151525" stroke-width="4" stroke-linejoin="round">
      <path d="M43 124v24l-17 6h31v-30m49 0v24l17 6H92v-30" fill="#ffcf42"/>
      <g transform="rotate(-8 74 78)">
        <path d="M15 16h101l17 17v102H15z" fill="#4660cf"/>
        <path d="M35 16h71v42H35z" fill="#cad7e8"/>
        <path d="M81 22h14v28H81z" fill="#283454"/>
        <path d="M30 135V70h88v65z" fill="#fff6cc"/>
        <path d="M31 79h86" stroke="#e56642"/>
        <path d="M52 94v10m43-10v10m-33 8q12 15 24 0" fill="none" stroke-linecap="round"/>
      </g>
    </g>
  </svg>`;

function tip(summary, machines, choice) {
  if (summary.querySelector('.badge[data-tone="error"]')) return "Psst! I can’t get the hub on the line. Is it still there?";
  const waiting = Number((summary.querySelector(".hero b") || {}).textContent);
  const working = Number((summary.querySelector(".fact b") || {}).textContent);
  const messages = [];
  if (waiting) {
    messages.push(`I found ${waiting} ${waiting === 1 ? "thread that needs" : "threads that need"} you! Shall I save a note for you?`);
  }
  const offline = machines.querySelector('.card[data-alert="down"] h2');
  if (offline) messages.push(`I lost touch with ${offline.textContent}. Want me to send a fax?`);
  const disk = machines.querySelector(".card:not([data-stale]) .meter[data-tone]");
  if (disk) {
    const name = disk.closest(".card").querySelector("h2").textContent;
    const volume = disk.parentElement.querySelector(".volume-top span").textContent;
    messages.push(`Ooh! ${volume} on ${name} is ${disk.firstElementChild.style.width} full. Time to dust off the floppies?`);
  }
  if (working) messages.push(`${working} ${working === 1 ? "agent is" : "agents are"} working! I’m saving a seat for you.`);
  return messages[Math.floor(choice * messages.length)] ||
    (machines.childElementCount ? "All quiet! I’ll just spin down for a bit." : "No machines yet! I’ll save you a spot.");
}

function diskette(pinned) {
  const summary = document.getElementById("summary");
  const machines = document.getElementById("machines");
  const choice = Math.random();
  const helper = document.createElement("aside");
  helper.className = "diskette";
  helper.innerHTML = assistant;
  const balloon = helper.querySelector(".balloon");
  document.body.append(helper);

  function place() {
    if (!summary.firstChild) {
      helper.style.visibility = "hidden";
      return;
    }
    balloon.textContent = tip(summary, machines, choice);
    helper.classList.remove("docked");
    helper.style.right = "";
    helper.style.visibility = "visible";
    const gap = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const { width, height } = helper.getBoundingClientRect();
    const bar = summary.getBoundingClientRect();
    const inset = 1.65 * gap;
    const top = Math.min(innerHeight, bar.top) - height - inset;
    const desktop = machines.getBoundingClientRect();
    const side = Math.min(inset, (desktop.width - width) / 2);

    // Use the blank space below a quiet machine’s last row. An alert owns its whole window.
    const occupied = [...machines.children].map((card) => {
      const rect = card.getBoundingClientRect();
      const last = card.querySelector(".threads > :last-child");
      const bottom = !card.matches(urgent) && last ? last.getBoundingClientRect().bottom : rect.bottom;
      return { left: rect.left, right: rect.right, top: rect.top, bottom };
    });
    for (const left of [desktop.right - width - side, desktop.left + side]) {
      if (top < 0 || left < 0 || left + width > innerWidth) continue;
      if (occupied.some((r) => left < r.right && left + width > r.left &&
        top < r.bottom && top + height + gap * 0.2 > r.top)) continue;
      helper.style.left = left + "px";
      helper.style.top = top + "px";
      return;
    }

    const space = summary.querySelector(".spacer").getBoundingClientRect();
    if (space.width > 10 * gap && bar.top >= 0 && bar.bottom <= innerHeight + 1) {
      helper.classList.add("docked");
      helper.style.left = space.left + "px";
      helper.style.top = bar.top + "px";
      helper.style.right = innerWidth - space.right + "px";
      if (helper.getBoundingClientRect().height > bar.height) {
        balloon.textContent = "Psst! " + summary.querySelector(".hero").textContent;
      }
      if (helper.getBoundingClientRect().bottom <= bar.bottom) return;
    }
    helper.style.visibility = "hidden";
  }

  // A redraw can turn the assistant's corner into an alert during its visit.
  const observer = new MutationObserver(place);
  observer.observe(summary, { childList: true });
  observer.observe(machines, { childList: true });
  addEventListener("resize", place);
  addEventListener("scroll", place, { passive: true });
  place();
  if (!pinned) setTimeout(() => {
    observer.disconnect();
    removeEventListener("resize", place);
    removeEventListener("scroll", place);
    helper.remove();
  }, 12000);
}

function blueScreen(pinned) {
  const screen = document.createElement("aside");
  screen.className = "bsod";
  screen.innerHTML = `<b>Fleetboard</b><p>A fatal exception 0E has occurred in DISKETTE.SYS at
0001:0000F1E7. The assistant has become self-aware.

*  Your agents will continue working in the background.
*  Do not attempt to format the assistant.</p><span>${pinned ? "Remove the bsod flag to continue " : "Please wait while the assistant composes itself "}</span>`;
  document.body.append(screen);
  if (!pinned) setTimeout(() => screen.remove(), 4500);
}

function occasionally(minMinutes, range, show) {
  setTimeout(() => {
    if (!document.hidden && !document.querySelector(".diskette, .bsod")) show(false);
    occasionally(minMinutes, range, show);
  }, (minMinutes + Math.random() * range) * 60000);
}

function start() {
  desktop();
  if (query.has("bsod")) blueScreen(true);
  else if (query.has("diskette")) diskette(true);
  else {
    occasionally(7, 9, diskette);
    occasionally(65, 55, blueScreen);
  }
}

// index.html injects this module from the head, before the wall necessarily exists.
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
else start();

// The desktop is separate from the redrawn windows and taskbar.
function desktop() {
  const icons = document.createElement("aside");
  icons.className = "win-desktop";
  icons.setAttribute("aria-hidden", "true");
  icons.innerHTML = `
    <div>
      <svg viewBox="0 0 36 34">
        <path d="M5 1h21l6 4v16l-4 2 6 3v7H2v-7l7-4H5z"/>
        <path fill="#888" d="M6 2h19l6 4v14l-5 2H6zM3 27h30v5H3z"/>
        <path fill="#d5d5d5" d="M6 2h20v19H6zM10 22h15v2l5 2H5zM4 28h28v3H4z"/>
        <path fill="white" d="M5 1h21v1H6v19H5zM3 26h30v1H3zM10 22h14v1H10z"/>
        <path fill="#373737" d="M26 4l5 3v1l-5-3zM8 4h16v14H8zM11 23h13v1H11zM17 29h11v1H17z"/>
        <path fill="#00185e" d="M9 5h14v12H9z"/>
        <path fill="#268ef1" d="M10 6h12v5H10z"/>
        <path fill="white" d="M10 7h4v1h2v1h-6zM17 10h2V9h2v1h1v1h-5z"/>
        <path fill="#00a931" d="M10 12h4v-1h4v2h4v3H10z"/>
        <path fill="#a9ff24" d="M10 12h4v-1h3v1h-3v1h-4zM20 19h3v1h-3zM6 29h3v1H6z"/>
      </svg>
      <span>Workstation</span>
    </div>
    <div>
      <svg viewBox="0 0 36 34">
        <path d="M1 6h3V4h11l3 3h14v8h4l-5 15H1z"/>
        <path fill="#d18a14" d="M2 7h3V5h9l3 3h14v19H2z"/>
        <path fill="#fff990" d="M2 6h2V4h10l3 3h14v2H16l-3-3H5v2H3v21H2z"/>
        <path fill="#fff" d="M6 10h22v9H6z"/>
        <path fill="#878787" d="M8 12h15v1H8zm0 2h18v1H8z"/>
        <path fill="#ffcf36" d="M3 29l4-14h28l-5 14z"/>
        <path fill="#fffda8" d="M3 29l4-14h28v1H8L4 29z"/>
        <path fill="#bd7613" d="M4 28h26l4-12h1l-5 13H4z"/>
      </svg>
      <span>Projects</span>
    </div>
    <div>
      <svg viewBox="0 0 36 34">
        <path d="M16 0h18v15h-6v2h7v4H16zM1 9h18v16h-7v2h8v4H0v-4h6v-2H1z"/>
        <path fill="#bbb" d="M17 1h16v13H17zM2 10h16v14H2zM23 15h4v2h-4zM7 25h4v2H7zM1 28h18v2H1zM19 18h15v2H19z"/>
        <path fill="#fff" d="M16 0h18v1H17v8h-1zM1 9h18v1H2v14H1zM20 17h14v1H20zM0 27h19v1H0z"/>
        <path fill="#00005e" d="M19 3h12v9H19zM4 12h12v10H4z"/>
        <path fill="#26addf" d="M20 4h10v6H20zM5 13h10v7H5z"/>
        <path fill="#ffce00" d="M24 21h2v4h6v2h-6v5h-6v-2h4v-3h-4v-2h4z"/>
        <path d="M26 26h6v2h-5v5h-7v-1h6z"/>
      </svg>
      <span>Network</span>
    </div>
    <div>
      <svg viewBox="0 0 36 34">
        <path d="M5 4h4V2h18v2h4v8h-1v9h-1v9h-4v2H11v-2H7v-9H6v-9H5z"/>
        <path fill="#b3cad5" d="M6 5h4V3h16v2h4v6h-1v9h-1v9h-4v2H12v-2H8v-9H7v-9H6z"/>
        <path fill="white" d="M6 5h4V3h16v1H11v2H7v2h4v2h14v1H9v9h1v8H8v-8H7v-9H6z"/>
        <path fill="#415265" d="M10 5h16v1h2v1h-3v1H11V7H8V6h2zM26 11h3v8h-1v9h-3v-8h1z"/>
        <path fill="#007a23" d="M13 17l4-5h3l3 5h-6l1-2h-1l-2 3zM15 18l2 5h-2v1h4v3h-5l-2-3 1-3h-2zM22 19l3 5-2 3h-3v2l-3-5 3-3v2h2l-2-3z"/>
      </svg>
      <span>Recycle Bin</span>
    </div>`;
  document.body.append(icons);
}
