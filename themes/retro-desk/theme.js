// Original miniature desktop icons. The menu bar and window hardware are CSS.
function desktop() {
  const icons = document.createElement("aside");
  icons.className = "mac-desktop";
  icons.setAttribute("aria-hidden", "true");
  icons.innerHTML = `
    <div>
      <svg viewBox="0 0 36 32">
        <path d="M5 5h26l4 14v7H1v-7z" fill="#c1c1c8"/>
        <path d="M6 6h24l3 12H3z" fill="#eeeef2"/>
        <path d="M2 19h32v6H2z" fill="#fff"/>
        <path d="M3 20h30v5H3z" fill="#b8b8c4"/>
        <path d="M4 6h2v5H5v4H4v4H2v7H1v-8h1v-4h1v-4h1zm28 0h-2v5h1v4h1v4h2v7h1v-8h-1v-4h-1v-4h-1zM5 5h26v1H5zM2 18h32v1H2zM1 25h34v1H1zM4 26h5v1H4zm23 0h5v1h-5zM5 21h5v3H5zM17 21h14v2H17z"/>
        <path d="M6 22h3v1H6z" fill="#41dc35"/>
        <path d="M8 9h18v1H8zm-1 3h20v1H7zm-1 3h22v1H6z" fill="#a0a0aa"/>
      </svg>
      <span>System HD</span>
    </div>
    <div>
      <svg viewBox="0 0 36 32">
        <path d="M2 6h2V4h10v2h2v2h18v19H2z"/>
        <path d="M3 7h2V5h8v2h2v2h18v17H3z" fill="#a6b9ed"/>
        <path d="M3 10h30v1H3z"/>
        <path d="M3 11h30v1H4v14H3z" fill="white"/>
        <path d="M32 12h1v14H4v-1h28z" fill="#6779ac"/>
        <path d="M6 7h7v1H6z" fill="#515585"/>
      </svg>
      <span>Projects</span>
    </div>
    <div>
      <svg viewBox="0 0 36 32">
        <path d="M6 4h7V1h10v3h7v2h2v3h-3v14h-1v6h-2v1H10v-1H8v-6H7V9H4V6h2z"/>
        <path fill="white" d="M15 2h6v2h-6zM7 5h22v2h2v1H5V7h2zM8 10h20v12h-1v6h-2v1H11v-1H9v-6H8z"/>
        <path fill="#bcbccc" d="M20 10h8v12h-1v6h-2v1h-5zM9 6h19v1H9z"/>
        <path d="M11 12h1v14h-1zm3 0h1v15h-1zm3 0h1v15h-1zm3 0h1v15h-1zm3 0h1v14h-1z"/>
      </svg>
      <span>Trash</span>
    </div>`;
  document.body.append(icons);
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", desktop, { once: true });
else desktop();
