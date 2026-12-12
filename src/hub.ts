// The hub: one connection per machine, an hour of history for each, and an HTTP server
// that gives the wall display its page and one summary of the fleet.

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { History, SAMPLE_INTERVAL_MS } from "./history.ts";
import { staticFile } from "./static.ts";
import { summarizeMachine } from "./summary.ts";
import { MachineConnection, type MachineConfig } from "./t3/connection.ts";

export interface Hub {
  readonly port: number;
  close(): Promise<void>;
}

export async function startHub(options: { machines: readonly MachineConfig[]; host: string; port: number }): Promise<Hub> {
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
    const path = new URL(request.url ?? "/", "http://hub").pathname;
    if (request.method !== "GET") {
      response.writeHead(405).end();
      return;
    }
    if (path === "/api/state") {
      const now = Date.now();
      const body = JSON.stringify({
        generatedAt: now,
        machines: fleet.map(({ connection, history }) => ({
          ...summarizeMachine(connection.state, now),
          history: history.series,
        })),
      });
      response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      response.end(body);
      return;
    }
    const file = await staticFile(path);
    if (!file) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "content-type": file.type, "cache-control": file.cache });
    response.end(file.body);
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, options.host, resolve);
  });

  return {
    port: (server.address() as AddressInfo).port,
    async close() {
      clearInterval(sampler);
      for (const { connection } of fleet) connection.stop();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
