#!/usr/bin/env node
// The `fleetboard` command: start the hub, add a machine, list themes, screenshot a theme.

import { readFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { parseArgs } from "node:util";

import { HOME, MACHINES_PATH, packagePath, USER_THEMES } from "./home.ts";
import { startHub } from "./hub.ts";
import { loadMachines, probeMachine, saveMachine } from "./machines.ts";
import { shoot, STANDARD_VIEWS, type View } from "./shot.ts";
import { listThemes } from "./static.ts";

const HELP = `Fleetboard: a wall display for your T3 Code machines.

  fleetboard                 Start the hub, then open the address it prints
      --lan                  Let other devices on your network open it (a TV, a tablet)
      --port <number>        Port to listen on (default 8787)
      --host <address>       Interface to listen on (default 127.0.0.1)

  fleetboard add             Add a machine to watch; asks for its address and a read-only token
      --url <address>        The machine's T3 Code address, such as http://mac-mini.local:3773
      --name <name>          Name to show on the wall (default: the machine's own)

  fleetboard themes          List the themes, and where to drop a new one

  fleetboard shot <theme>    Screenshot a theme with made-up machines, in every standard layout
      --out <folder>         Where to write the images (default ./fleetboard-shots)
      --machines <number>    One view with this many machines instead of the standard set
      --primary <name>       ... with this machine shown larger (try "Mac mini")
      --size <w>x<h>         ... at this screen size (default 1920x1080)
      --scale <number>       ... at this pixel density (default 1)
      --query <text>         ... with this added to the address, such as "bsod"
      --name <text>          ... saved as <theme>-<name>.png (default "custom")

Your machine list and your own themes live in ${HOME}.
`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    help: { type: "boolean", short: "h" },
    version: { type: "boolean", short: "v" },
    lan: { type: "boolean" },
    port: { type: "string" },
    host: { type: "string" },
    url: { type: "string" },
    name: { type: "string" },
    out: { type: "string" },
    machines: { type: "string" },
    primary: { type: "string" },
    size: { type: "string" },
    scale: { type: "string" },
    query: { type: "string" },
  },
});

async function version(): Promise<string> {
  return (JSON.parse(await readFile(packagePath("package.json"), "utf8")) as { version: string }).version;
}

async function start(): Promise<void> {
  const machines = await loadMachines();
  // Loopback unless asked: the hub has no sign-in yet, and it lists thread titles.
  const host = values.host ?? process.env.FLEETBOARD_HOST ?? (values.lan ? "0.0.0.0" : "127.0.0.1");
  const hub = await startHub({ machines, host, port: Number(values.port ?? process.env.FLEETBOARD_PORT ?? 8787) });

  const local = `http://127.0.0.1:${hub.port}`;
  const open = host === "0.0.0.0" || host === "::";
  const others = open
    ? Object.values(networkInterfaces())
        .flat()
        .filter((address) => address?.family === "IPv4" && !address.internal)
        .map((address) => `http://${address?.address}:${hub.port}`)
    : [];
  const themes = (await listThemes()).map((theme) => theme.id);

  console.log(`Fleetboard ${await version()}\n`);
  console.log(
    machines.length > 0
      ? `  Machines   ${machines.length}, from ${MACHINES_PATH}`
      : `  Machines   none yet. Add one with: fleetboard add`,
  );
  console.log(`  Display    ${host === "127.0.0.1" || open ? local : `http://${host}:${hub.port}`}`);
  for (const address of others) console.log(`             ${address}  (from other devices)`);
  if (!open && host === "127.0.0.1") {
    console.log(`             Only this computer can open it. Start with --lan to show it on a TV or tablet.`);
  }
  console.log(`  Preview    ${local}/?demo  (made-up machines)`);
  console.log(`  Themes     ${themes.join(", ")}`);
  console.log(`             Add ?theme=<name> to the address. The display remembers it.\n`);

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => void hub.close().then(() => process.exit(0)));
  }
}

async function add(): Promise<void> {
  let hidden = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!hidden) process.stdout.write(chunk);
      done();
    },
  });
  const prompt = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY === true });
  const ask = async (question: string, secret = false) => {
    const answer = prompt.question(question);
    hidden = secret;
    try {
      return (await answer).trim();
    } finally {
      if (secret) {
        hidden = false;
        process.stdout.write("\n");
      }
    }
  };

  try {
    const url = (values.url ?? (await ask("Address of the T3 Code machine (such as http://mac-mini.local:3773): "))).replace(/\/+$/, "");
    if (!/^https?:\/\//.test(url)) throw new Error(`"${url}" is not an address. It should start with http:// or https://.`);
    const name = values.name ?? (process.stdin.isTTY ? await ask("Name to show on the wall (Enter for the machine's own): ") : "");
    console.log(
      "\nOn that machine, make a read-only token. It can read thread summaries and load, and cannot\n" +
        "send messages, approve requests or open terminals:\n\n" +
        "  t3 auth session issue --scope orchestration:read --ttl 365d --label fleetboard --token-only\n",
    );
    const token = await ask("Paste the token (it stays hidden): ", true);
    if (!token) throw new Error("No token given.");

    console.log(`Checking ${url} ...`);
    const result = await probeMachine({ url, token });
    if (result.phase !== "online") {
      const why =
        result.phase === "unauthorized"
          ? "The machine rejected the token."
          : result.phase === "incompatible"
            ? `The machine runs a version this hub cannot read (${result.error ?? "protocol mismatch"}).`
            : `${result.error ? result.error[0]?.toUpperCase() + result.error.slice(1) : "The machine did not answer"}.`;
      throw new Error(`${why} Nothing was saved.`);
    }
    await saveMachine({ url, token, ...(name ? { name } : {}) });
    console.log(`Added ${name || result.label}. Restart the hub if it is running.`);
  } finally {
    prompt.close();
  }
}

async function themes(): Promise<void> {
  for (const theme of await listThemes()) {
    console.log(`${theme.id.padEnd(20)} ${theme.builtIn ? "built in" : theme.folder}`);
  }
  console.log(`\nTo add your own, drop a folder with a theme.css into ${USER_THEMES}`);
  console.log(`The guide is at ${packagePath("themes/README.md")}`);
}

async function shot(): Promise<void> {
  const theme = positionals[1];
  if (!theme) throw new Error("Which theme? For example: fleetboard shot default");
  if (!(await listThemes()).some((entry) => entry.id === theme)) {
    throw new Error(`No theme named "${theme}". Run "fleetboard themes" to list them.`);
  }
  const custom = values.machines ?? values.primary ?? values.size ?? values.scale ?? values.query;
  let views = STANDARD_VIEWS;
  if (custom !== undefined) {
    const [width, height] = (values.size ?? "1920x1080").split("x").map(Number);
    if (!width || !height) throw new Error(`--size should look like 1920x1080, not "${values.size}".`);
    const query = [
      values.machines ? `demo=${Number(values.machines)}` : "demo",
      values.primary ? `primary=${encodeURIComponent(values.primary)}` : "",
      values.query ?? "",
    ];
    const view: View = { name: values.name ?? "custom", query: query.filter(Boolean).join("&"), width, height, scale: Number(values.scale ?? 1) };
    views = [view];
  }
  for (const file of await shoot(theme, views, values.out ?? "fleetboard-shots")) console.log(file);
}

const command = positionals[0] ?? "start";
const commands: Record<string, () => Promise<void>> = { start, add, themes, shot };

try {
  if (values.help) console.log(HELP);
  else if (values.version) console.log(await version());
  else if (commands[command]) await commands[command]();
  else throw new Error(`Unknown command "${command}". Run "fleetboard --help".`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
