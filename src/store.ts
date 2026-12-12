import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { HOME } from "./home.ts";

export const HUB_PATH = join(HOME, "hub.json");

export interface Display {
  id: string;
  name: string;
  hash: string;
  lastSeen: number;
  theme?: string;
  primary?: string;
}

export interface Store {
  password: string | null;
  sessions: { hash: string; expires: number }[];
  displays: Display[];
  historyMinutes?: number;
}

// Read fresh so a password reset from the CLI takes effect on the next request.
export function readStore(path = HUB_PATH): Store {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return { password: null, sessions: [], displays: [] };
  }
}

export function savePrivate(path: string, data: unknown, indent = 2) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temp = path + "." + randomUUID();
  writeFileSync(temp, JSON.stringify(data, null, indent) + "\n", { mode: 0o600, flag: "wx" });
  renameSync(temp, path);
}
