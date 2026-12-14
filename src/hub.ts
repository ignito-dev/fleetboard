// The hub: one connection per machine, rolling history for each, and an HTTP server
// that gives the wall display its page and one summary of the fleet.

import { watchFile, unwatchFile } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { join } from "node:path";
import type { AddressInfo } from "node:net";

import { createAuth, display, field, HttpError, owner, requireOwner } from "./auth.ts";
import { HUB_PATH, readStore, savePrivate } from "./store.ts";
import { HOME } from "./home.ts";
import {
  DEFAULT_HISTORY_MINUTES, HISTORY_MINUTES, History, historyKey, readHistory, SAMPLE_INTERVAL_MS, saveHistory,
} from "./history.ts";
import { loadMachines, reason, updateMachine } from "./machines.ts";
import { listThemes, resolveTheme, staticFile } from "./static.ts";
import { isVisibleOnWall, summarizeFleet } from "./summary.ts";
import { MachineConnection, type MachineConfig } from "./t3/connection.ts";

export interface Hub {
  readonly address: string;
  readonly setup: string | null;
  readonly shortcut: string | null;
  readonly port: number;
  close(): Promise<void>;
}

// Keep the destination fixed and preserve bare flags such as ?tv and ?manage.
function localLocation(path: "/" | "/link" | "/manage", params: URLSearchParams): string {
  const query = Array.from(params, ([key, value]) => {
    const name = encodeURIComponent(key);
    if (name && !value) return name;
    return name + "=" + encodeURIComponent(value);
  });
  return query.length ? path + "?" + query.join("&") : path;
}

async function readPost(req: IncomingMessage): Promise<Record<string, unknown>> {
  const { origin, host } = req.headers;
  if (!host || (origin !== "http://" + host && origin !== "https://" + host) ||
      req.headers["content-type"]?.split(";")[0] !== "application/json" ||
      (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin")) {
    throw new HttpError(403, "Open this page directly on the hub.");
  }
  let raw = "";
  req.setEncoding("utf8");
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 16384) throw new HttpError(413, "Request too large.");
  }
  const data = JSON.parse(raw || "{}");
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new HttpError(400, "Invalid request.");
  return data;
}

interface Options {
  machines: readonly MachineConfig[];
  host: string;
  port: number;
  storePath?: string;
  machinePath?: string;
  builtInOnly?: boolean;
}

export async function startHub(options: Options): Promise<Hub> {
  const storePath = options.storePath ?? HUB_PATH;
  const machinePath = options.machinePath;
  const auth = createAuth(storePath);
  const historyPath = options.storePath ? storePath + ".history.json" : join(HOME, "history.json");
  const configured = readStore(storePath).historyMinutes;
  let historyMinutes = configured && HISTORY_MINUTES.includes(configured) ? configured : DEFAULT_HISTORY_MINUTES;
  let historyWriteFailed = false;
  let fleet: { config: MachineConfig; connection: MachineConnection; history: History }[] = [];
  let closed = false;

  function persistHistory() {
    try {
      saveHistory(historyPath, fleet);
      historyWriteFailed = false;
    } catch {
      if (!historyWriteFailed) console.warn("Could not save graph history. Keeping readings in memory.");
      historyWriteFailed = true;
    }
  }

  function sync(machines: readonly MachineConfig[], saved?: Map<string, History>) {
    if (closed) return;
    const previous = new Map(fleet.map(entry => [entry.config.id, entry]));
    fleet = machines.map(config => {
      const current = previous.get(config.id);
      if (current && current.config.url === config.url && current.config.token === config.token &&
          current.config.name === config.name) {
        previous.delete(config.id);
        return current;
      }
      const connection = new MachineConnection(config, () => undefined);
      connection.start();
      const history = current?.config.url === config.url ? current.history : saved?.get(historyKey(config)) ?? new History();
      history.trim(Date.now(), historyMinutes);
      return { config, connection, history };
    });
    for (const { connection } of previous.values()) connection.stop();
    if (previous.size || saved?.size) persistHistory();
  }

  function summaries(now: number) {
    return summarizeFleet(fleet.map(entry => entry.connection.state), now);
  }

  function refresh() {
    try {
      sync(loadMachines(machinePath));
    } catch {
      console.warn("Could not read the machine list. Keeping the last working configuration.");
    }
  }

  async function manage(request: IncomingMessage, path: string, body: Record<string, unknown>) {
    const settings = readStore(storePath);
    requireOwner(request, settings);
    if (path === "/api/manage/history") {
      const minutes = body.minutes;
      if (typeof minutes !== "number" || !HISTORY_MINUTES.includes(minutes)) {
        throw new HttpError(400, "Choose a graph history period from the list.");
      }
      savePrivate(storePath, { ...settings, historyMinutes: minutes });
      historyMinutes = minutes;
      for (const { history } of fleet) history.trim(Date.now(), minutes);
      persistHistory();
      return { historyMinutes, historyWriteFailed };
    }
    if (path.startsWith("/api/manage/machines/") && machinePath) {
      const action = path.slice("/api/manage/machines/".length);
      sync(await updateMachine(action, body, machinePath));
      if (action === "remove") {
        const store = readStore(storePath);
        for (const screen of store.displays) if (screen.primary === body.id) delete screen.primary;
        savePrivate(storePath, store);
      }
      return {};
    }
    if (path === "/api/manage/displays/edit" || path === "/api/manage/displays/unlink") {
      const themes = await listThemes();
      const store = readStore(storePath);
      requireOwner(request, store);
      const screen = store.displays.find(d => d.id === body.id);
      if (!screen) throw new HttpError(404, "Display no longer linked.");
      if (path.endsWith("/unlink")) {
        store.displays.splice(store.displays.indexOf(screen), 1);
      } else {
        const theme = themes.find(t => t.id === body.theme);
        if (!theme) throw new HttpError(400, "Select an available theme.");
        const primary = body.primary ? field(body, "primary", 128) : "";
        if (primary && !fleet.some(m => m.config.id === primary)) throw new HttpError(400, "Select an available machine.");
        screen.name = field(body, "name");
        screen.theme = theme.id;
        screen.primary = primary;
      }
      savePrivate(storePath, store);
      return {};
    }
    throw new HttpError(404, "Unknown operation.");
  }

  const server = createServer(async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    // Tizen 5.5 also strips Origin from same-origin POSTs under no-referrer.
    response.setHeader("Referrer-Policy", "same-origin");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("X-Frame-Options", "DENY");
    function json(data: unknown, status = 200) {
      response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(data));
    }
    try {
      const url = new URL(request.url ?? "/", "http://hub");
      const path = url.pathname;
      if (request.method === "POST") {
        const body = await readPost(request);
        if (path.startsWith("/api/manage/")) return json(await manage(request, path, body));
        return json(await auth.post(path, request, response, body));
      }
      if (request.method !== "GET") throw new HttpError(405, "Method not allowed.");
      if (path === "/.well-known/fleetboard") {
        response.setHeader("Access-Control-Allow-Origin", "*");
        return json({ fleetboard: 1, address: request.socket.localAddress?.replace(/^::ffff:/, ""), port: request.socket.localPort });
      }
      const id = url.searchParams.get("theme");
      if (path === "/" && id) {
        const theme = await resolveTheme(id, options.builtInOnly);
        if (theme !== id) {
          url.searchParams.set("theme", theme);
          response.writeHead(302, { location: localLocation("/", url.searchParams) }).end();
          return;
        }
      }
      if (path === "/api/link/status") return json(auth.status(request));
      if (path === "/manage.html" || path === "/link.html" || path === "/index.html") {
        const target = path === "/manage.html" ? "/manage" : path === "/link.html" ? "/link" : "/";
        response.writeHead(302, { location: localLocation(target, url.searchParams) }).end();
        return;
      }
      if (path === "/manage" && !owner(request, readStore(storePath))) {
        response.writeHead(303, { location: "/link?manage" }).end();
        return;
      }
      if (path === "/api/manage") {
        const store = readStore(storePath);
        requireOwner(request, store);
        return json({
          historyMinutes, historyOptions: HISTORY_MINUTES, historyWriteFailed,
          machines: fleet.map(({ config, connection }) => ({
            id: config.id, name: config.name ?? "", label: connection.state.label, url: config.url,
            phase: connection.state.phase, reason: reason(connection.state.phase),
          })),
          displays: await Promise.all(store.displays.map(async ({ id, name, lastSeen, theme, primary }) => ({
            id, name, lastSeen, theme: await resolveTheme(theme), primary: primary ?? "",
          }))),
          themes: (await listThemes()).map(t => ({ id: t.id, thumbnail: t.thumbnail })),
        });
      }
      if (path === "/api/state") {
        const store = readStore(storePath);
        const screen = display(request, store);
        if (!screen && !owner(request, store)) throw new HttpError(401, "Link this display.");
        const now = Date.now();
        if (screen && now - screen.lastSeen >= 30000) {
          screen.lastSeen = now;
          savePrivate(storePath, store);
        }
        const all = summaries(now).map((machine, i) => ({
          ...machine,
          history: fleet[i]!.history.series,
        }));
        const machines = all.filter((machine) => isVisibleOnWall(machine, now));
        return json({
          generatedAt: now,
          historyMinutes,
          configuredMachines: all.length,
          display: screen ? { theme: await resolveTheme(screen.theme), primary: screen.primary ?? "" } : null,
          machines,
        });
      }
      const file = await staticFile(path, options.builtInOnly);
      if (!file) throw new HttpError(404, "Page not found.");
      response.writeHead(200, { "content-type": file.type, "cache-control": file.cache });
      response.end(file.body);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      if (error instanceof SyntaxError || error instanceof URIError) return json({ error: "Invalid request." }, 400);
      json({ error: "Hub error. Check the hub configuration." }, 500);
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, options.host, resolve);
  });

  const sampler = setInterval(() => {
    const now = Date.now();
    summaries(now).forEach((machine, i) => fleet[i]!.history.record(machine, now, historyMinutes));
    if (fleet.length || historyWriteFailed) persistHistory();
  }, SAMPLE_INTERVAL_MS);

  sync(options.machines, readHistory(historyPath));
  if (machinePath) watchFile(machinePath, { interval: 2000 }, refresh);
  return {
    setup: auth.setup,
    shortcut: auth.shortcut,
    address: (server.address() as AddressInfo).address,
    port: (server.address() as AddressInfo).port,
    async close() {
      closed = true;
      if (machinePath) unwatchFile(machinePath, refresh);
      clearInterval(sampler);
      for (const { connection } of fleet) connection.stop();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
