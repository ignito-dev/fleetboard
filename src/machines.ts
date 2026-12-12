// The machine list: which T3 Code servers the hub reads, and the read-only token for each.

import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import { MACHINES_PATH } from "./home.ts";
import { MachineConnection, type ConnectionPhase, type MachineConfig } from "./t3/connection.ts";

type Entry = Partial<Omit<MachineConfig, "id">> & { id?: string };

async function readEntries(path: string): Promise<Entry[]> {
  const raw = await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (raw === null) return [];
  return (JSON.parse(raw) as { machines?: Entry[] }).machines ?? [];
}

/** The machines to watch. An absent file is an empty list: the hub starts before any are added. */
export async function loadMachines(path = MACHINES_PATH): Promise<MachineConfig[]> {
  return (await readEntries(path)).map((machine, index) => {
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

/** Adds a machine to the list. The file holds tokens, so only its owner may read it. */
export async function saveMachine(entry: { url: string; token: string; name?: string }, path = MACHINES_PATH): Promise<void> {
  const machines = await readEntries(path);
  machines.push(entry);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, `${JSON.stringify({ machines }, null, 2)}\n`, { mode: 0o600 });
  await chmod(path, 0o600);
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
