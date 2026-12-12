// The machine list: which T3 Code servers the hub reads, and the read-only token for each.

import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { HttpError, field } from "./auth.ts";
import { savePrivate } from "./store.ts";

import { MACHINES_PATH } from "./home.ts";
import { MachineConnection, type ConnectionPhase, type MachineConfig } from "./t3/connection.ts";

type Entry = Partial<Omit<MachineConfig, "id">> & { id?: string };

function readEntries(path: string): Entry[] {
  try {
    return JSON.parse(readFileSync(path, "utf8")).machines ?? [];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return [];
  }
}

/** The machines to watch. An absent file is an empty list: the hub starts before any are added. */
export function loadMachines(path = MACHINES_PATH): MachineConfig[] {
  return readEntries(path).map((machine, index) => {
    if (!machine.url || !machine.token) {
      throw new Error(`Machine ${index + 1} in ${path} needs both "url" and "token".`);
    }
    return {
      id: machine.id ?? `machine-${index + 1}`,
      url: machine.url,
      token: machine.token,
      ...(machine.name ? { name: machine.name } : {}),
    };
  });
}

export function reason(phase: ConnectionPhase) {
  switch (phase) {
    case "online": return "";
    case "connecting": return "Waiting for the first update.";
    case "incompatible": return "This T3 Code version uses a different protocol.";
    case "unauthorized": return "The machine rejected the token. Replace it with a new read token.";
    case "offline": return "Cannot reach T3 Code. Check the address, network and server.";
  }
}

function address(value: string) {
  const url = URL.parse(value);
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new HttpError(400, "Use an HTTP or HTTPS address without credentials, query or fragment.");
  }
  return url.href.replace(/\/+$/, "");
}

export async function updateMachine(action: string, body: Record<string, unknown>, path = MACHINES_PATH) {
  const adding = action === "add";
  const id = adding ? randomUUID() : field(body, "id", 128);
  const previous = loadMachines(path).find(m => m.id === id);
  if (!adding && !previous) throw new HttpError(404, "Machine no longer exists.");
  let entry: MachineConfig | undefined;
  if (adding || action === "edit") {
    const url = previous?.url ?? address(field(body, "url", 2048));
    const name = body.name ? field(body, "name") : "";
    const token = !adding && !body.token ? previous!.token : field(body, "token", 8192);
    if (token !== previous?.token) {
      const { phase } = await probeMachine({ url, token });
      if (phase !== "online") throw new HttpError(400, reason(phase === "connecting" ? "offline" : phase));
    }
    entry = { id, url, token, ...(name ? { name } : {}) };
  } else if (action !== "remove") {
    throw new HttpError(404, "Unknown operation.");
  }
  // Other probes can finish while this one is connecting. Merge into the current list.
  const machines = loadMachines(path);
  const index = machines.findIndex(m => m.id === id);
  if (previous && JSON.stringify(machines[index]) !== JSON.stringify(previous)) {
    throw new HttpError(409, "Machine changed. Reload before trying again.");
  }
  if (!entry) machines.splice(index, 1);
  else if (adding) {
    if (machines.some(m => m.url.replace(/\/+$/, "") === entry.url)) throw new HttpError(409, "This address is already listed.");
    machines.push(entry);
  } else machines[index] = entry;
  savePrivate(path, { machines });
  return machines;
}

/** Connects once and reports how it went, so a wrong address or token is caught before it is saved. */
export async function probeMachine(
  config: { url: string; token: string },
  timeoutMs = 15_000,
): Promise<{ phase: ConnectionPhase; label: string; error: string | null }> {
  const settled = Promise.withResolvers<void>();
  const connection = new MachineConnection({ id: "probe", ...config }, () => {
    if (connection.state.phase !== "connecting") settled.resolve();
  });
  const timer = setTimeout(settled.resolve, timeoutMs);
  connection.start();
  await settled.promise;
  clearTimeout(timer);
  connection.stop();
  const { phase, label, error } = connection.state;
  return { phase, label, error };
}
