// The hub: one connection per machine, an hour of history for each, and an HTTP server
// that gives the wall display its page and one summary of the fleet.

import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

import { createAuth, display, HttpError, owner } from "./auth.ts";
import { HUB_PATH, readStore } from "./store.ts";
import { History, SAMPLE_INTERVAL_MS } from "./history.ts";
import { staticFile } from "./static.ts";
import { summarizeMachine } from "./summary.ts";
import { MachineConnection, type MachineConfig } from "./t3/connection.ts";

export interface Hub {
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

export async function startHub(options: { machines: readonly MachineConfig[]; host: string; port: number; storePath?: string }): Promise<Hub> {
  const storePath = options.storePath ?? HUB_PATH;
  const auth = createAuth(storePath);
  const fleet = options.machines.map((machine) => ({
    connection: new MachineConnection(machine, () => undefined),
    history: new History(),
  }));
  for (const { connection } of fleet) connection.start();

  const sampler = setInterval(() => {
    const now = Date.now();
    for (const { connection, history } of fleet) {
      history.record(summarizeMachine(connection.state, now), now);
    }
  }, SAMPLE_INTERVAL_MS);

  const server = createServer(async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("X-Frame-Options", "DENY");
    function json(data: unknown, status = 200) {
      response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(data));
    }
    try {
      const path = new URL(request.url ?? "/", "http://hub").pathname;
      if (request.method === "POST") {
        const body = await readPost(request);
        return json(await auth.post(path, request, response, body));
      }
      if (request.method !== "GET") throw new HttpError(405, "Method not allowed.");
      if (path === "/api/link/status") return json(auth.status(request));
      if (path === "/api/state") {
        const store = readStore(storePath);
        if (!display(request, store) && !owner(request, store)) throw new HttpError(401, "Link this display.");
        const now = Date.now();
        return json({
          generatedAt: now,
          machines: fleet.map(({ connection, history }) => ({
            ...summarizeMachine(connection.state, now),
            history: history.series,
          })),
        });
      }
      const file = await staticFile(path);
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

  return {
    setup: auth.setup,
    shortcut: auth.shortcut,
    port: (server.address() as AddressInfo).port,
    async close() {
      clearInterval(sampler);
      for (const { connection } of fleet) connection.stop();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
