// Where the hub keeps what belongs to the person running it: the machine list and any
// themes they dropped in. The hub's own files may live in an npx cache nobody looks in.

import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const HOME = process.env.FLEETBOARD_HOME ?? join(homedir(), ".fleetboard");
export const MACHINES_PATH = process.env.FLEETBOARD_CONFIG ?? join(HOME, "machines.json");
export const USER_THEMES = join(HOME, "themes");

/** A file that ships with the hub, by its path from the package root. */
export const packagePath = (file: string) => fileURLToPath(new URL(`../${file}`, import.meta.url));
