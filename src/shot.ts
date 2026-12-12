// Screenshots of the wall display with made-up data, so a theme can be looked at without
// a TV, a browser window or any machines. It starts a hub of its own on a free port and
// drives headless Chrome over its debugging socket.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { startHub } from "./hub.ts";

export interface View {
  readonly name: string;
  readonly query: string;
  readonly width: number;
  readonly height: number;
  readonly scale: number;
}

/** The views a theme has to hold up in. */
export const STANDARD_VIEWS: readonly View[] = [
  { name: "1", query: "demo=1", width: 1920, height: 1080, scale: 1 },
  { name: "4", query: "demo", width: 1920, height: 1080, scale: 1 },
  { name: "7", query: "demo=7", width: 1920, height: 1080, scale: 1 },
  { name: "12", query: "demo=12", width: 1920, height: 1080, scale: 1 },
  { name: "primary", query: "demo=6&primary=Mac%20mini", width: 1920, height: 1080, scale: 1 },
  { name: "tablet", query: "demo", width: 1180, height: 820, scale: 1 },
  { name: "phone", query: "demo", width: 390, height: 844, scale: 2 },
];

const CHROME_PATHS = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
];

// A still cannot show a pulse, so the alert rings are held at their brightest.
const FROZEN_RINGS = `
.card[data-alert="attention"]::after { animation: none !important; opacity: 0.9; }
.card[data-alert="failed"]::after { animation: none !important; opacity: 1; }
`;

// Ready means: cards drawn, fonts loaded, and two frames later so the lists are fitted.
// The page's own settings are forgotten afterwards so one view cannot leak into the next.
const SETTLE = `new Promise((resolve, reject) => {
  const started = Date.now();
  const check = () => {
    if (document.querySelector(".card, .empty") && document.fonts.status === "loaded") {
      const style = document.createElement("style");
      style.textContent = ${JSON.stringify(FROZEN_RINGS)};
      document.head.append(style);
      localStorage.clear();
      return requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => resolve(true), 150)));
    }
    if (Date.now() - started > 15000) return reject(new Error("the page drew no cards within 15 seconds"));
    setTimeout(check, 50);
  };
  check();
})`;

/** Writes `<theme>-<view>.png` for each view into `outDir` and returns the paths. */
export async function shoot(theme: string, views: readonly View[], outDir: string, thumbnail = false): Promise<string[]> {
  const chromePath = process.env.CHROME ?? CHROME_PATHS.find((path) => existsSync(path));
  if (!chromePath) {
    throw new Error("No Chrome, Chromium or Edge found. Set CHROME to the browser's path.");
  }
  const profile = await mkdtemp(join(tmpdir(), "fleetboard-shot-"));
  const hub = await startHub({
    machines: [], host: "127.0.0.1", port: 0, storePath: join(profile, "hub.json"), builtInOnly: thumbnail,
  });
  const chrome = spawn(
    chromePath,
    ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  let socket: WebSocket | undefined;
  let quit = async () => {};

  try {
    // Chrome prints the address of its debugging socket once it is up.
    const socketUrl = await new Promise<string>((done, fail) => {
      let seen = "";
      chrome.stderr.on("data", (chunk: Buffer) => {
        seen += chunk.toString();
        const match = /DevTools listening on (ws:\/\/\S+)/.exec(seen);
        if (match?.[1]) done(match[1]);
      });
      chrome.on("error", () => fail(new Error(`could not start the browser at ${chromePath}`)));
      chrome.on("exit", () => fail(new Error("the browser exited before it was ready")));
      setTimeout(() => fail(new Error("the browser did not start within 20 seconds")), 20_000).unref();
    });

    const browser = new WebSocket(socketUrl);
    socket = browser;
    await new Promise<void>((done, fail) => {
      browser.onopen = () => done();
      browser.onerror = () => fail(new Error("could not connect to the browser"));
    });
    const waiting = new Map<number, { done: (value: Record<string, unknown>) => void; fail: (error: Error) => void }>();
    let nextId = 0;
    browser.onmessage = (event) => {
      const message = JSON.parse(String(event.data)) as { id?: number; error?: { message: string }; result?: Record<string, unknown> };
      const entry = message.id === undefined ? undefined : waiting.get(message.id);
      if (!entry || message.id === undefined) return;
      waiting.delete(message.id);
      if (message.error) entry.fail(new Error(message.error.message));
      else entry.done(message.result ?? {});
    };
    const send = (method: string, params: object = {}, sessionId?: string) =>
      new Promise<Record<string, unknown>>((done, fail) => {
        const id = (nextId += 1);
        waiting.set(id, { done, fail });
        browser.send(JSON.stringify({ id, method, params, sessionId }));
      });

    quit = () => send("Browser.close").then(() => undefined);

    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const page = (method: string, params?: object) => send(method, params, String(sessionId));

    await mkdir(outDir, { recursive: true });
    const written: string[] = [];
    for (const view of views) {
      await page("Emulation.setDeviceMetricsOverride", { width: view.width, height: view.height, deviceScaleFactor: view.scale, mobile: false });
      await page("Page.navigate", { url: `http://127.0.0.1:${hub.port}/?${view.query}&theme=${encodeURIComponent(theme)}` });
      const settled = await page("Runtime.evaluate", { expression: SETTLE, awaitPromise: true });
      const failure = settled.exceptionDetails as { exception?: { description?: string } } | undefined;
      if (failure) throw new Error(failure.exception?.description ?? "the page failed to draw");
      const { data } = await page("Page.captureScreenshot", { format: "png" });
      const out = resolve(outDir, thumbnail ? "thumb.png" : `${theme}-${view.name}.png`);
      await writeFile(out, Buffer.from(String(data), "base64"));
      written.push(out);
    }
    return written;
  } finally {
    // Asked to quit, the browser takes its helper processes with it; a signal alone can
    // leave it running. The signal is for a browser that never came up or stopped answering.
    if (chrome.exitCode === null && chrome.signalCode === null) {
      const gone = new Promise<void>((done) => chrome.once("exit", () => done()));
      const forced = setTimeout(() => chrome.kill("SIGKILL"), 3000);
      quit().catch(() => chrome.kill("SIGKILL"));
      await gone;
      clearTimeout(forced);
    }
    socket?.close();
    await hub.close();
    await rm(profile, { recursive: true, force: true }).catch(() => undefined);
  }
}
