// The hub: one connection per machine, an hour of history for each, and an HTTP server
// that gives the wall display its page and one summary of the fleet.

import { watchFile, unwatchFile } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

import { createAuth, display, field, HttpError, owner, requireOwner } from "./auth.ts";
import { HUB_PATH, readStore, savePrivate } from "./store.ts";
import { History, SAMPLE_INTERVAL_MS } from "./history.ts";
import { loadMachines, reason, updateMachine } from "./machines.ts";
import { listThemes, resolveTheme, staticFile } from "./static.ts";
import { summarizeMachine } from "./summary.ts";
import { MachineConnection, type MachineConfig } from "./t3/connection.ts";

export interface Hub {
  readonly address: string;
  readonly setup: string | null;
  readonly shortcut: string | null;
  readonly port: number;
  close(): Promise<void>;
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
  let fleet: { config: MachineConfig; connection: MachineConnection; history: History }[] = [];
  let closed = false;
  function sync(machines: readonly MachineConfig[]) {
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
      return { config, connection, history: current?.history ?? new History() };
    });
    for (const { connection } of previous.values()) connection.stop();
  }

  function refresh() {
    try {
      sync(loadMachines(machinePath));
    } catch {
      console.warn("Could not read the machine list. Keeping the last working configuration.");
    }
  }

  async function manage(request: IncomingMessage, path: string, body: Record<string, unknown>) {
    requireOwner(request, readStore(storePath));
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
    response.setHeader("Referrer-Policy", "no-referrer");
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
          response.writeHead(302, { location: "/" + url.search }).end();
          return;
        }
      }
      if (path === "/api/link/status") return json(auth.status(request));
      if (path === "/manage.html" && !owner(request, readStore(storePath))) {
        response.writeHead(303, { location: "/link.html?manage" }).end();
        return;
      }
      if (path === "/api/manage") {
        const store = readStore(storePath);
        requireOwner(request, store);
        return json({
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
        return json({
          generatedAt: now,
          display: screen ? { theme: await resolveTheme(screen.theme), primary: screen.primary ?? "" } : null,
          machines: fleet.map(({ connection, history }) => ({
            ...summarizeMachine(connection.state, now),
            history: history.series,
          })),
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
    for (const { connection, history } of fleet) {
      history.record(summarizeMachine(connection.state, now), now);
    }
  }, SAMPLE_INTERVAL_MS);

  sync(options.machines);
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
