#!/usr/bin/env node
// The `fleetboard` command: start the hub, add a machine, list themes, screenshot a theme.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { networkInterfaces } from "node:os";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { parseArgs } from "node:util";

import { changePassword } from "./auth.ts";
import { HOME, MACHINES_PATH, packagePath, USER_THEMES } from "./home.ts";
import { discover } from "./discover.ts";
import { startHub } from "./hub.ts";
import { loadMachines, updateMachine } from "./machines.ts";
import { shoot, STANDARD_VIEWS, type View } from "./shot.ts";
import { listThemes } from "./static.ts";

const HELP = `Fleetboard: a wall display for your T3 Code machines.

  fleetboard                 Start the hub, then open the address it prints
      --local                Listen only on this computer and disable discovery
      --no-discovery         Do not advertise the hub to TV apps
      --port <number>        Port to listen on (default 8787)
      --host <address>       Interface to listen on (default 0.0.0.0)

  fleetboard password        Set a new owner password and sign out all owners
  fleetboard add             Add a machine to watch; asks for its address and a read-only token
      --url <address>        The machine's T3 Code address, such as http://mac-mini.local:3773
      --name <name>          Name to show on the wall (default: the machine's own)

  fleetboard themes          List the themes, and where to drop a new one

  fleetboard shot --thumbnails   Generate 480px previews of built-in themes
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
    local: { type: "boolean" },
    "no-discovery": { type: "boolean" },
    port: { type: "string" },
    host: { type: "string" },
    url: { type: "string" },
    name: { type: "string" },
    out: { type: "string" },
    machines: { type: "string" },
    primary: { type: "string" },
    size: { type: "string" },
    scale: { type: "string" },
    thumbnails: { type: "boolean" },
    query: { type: "string" },
  },
});

async function version(): Promise<string> {
  return (JSON.parse(await readFile(packagePath("package.json"), "utf8")) as { version: string }).version;
}

async function start(): Promise<void> {
  const machines = loadMachines();
  const host = values.local ? "127.0.0.1" : values.host ?? process.env.FLEETBOARD_HOST ?? "0.0.0.0";
  const hub = await startHub({ machines, machinePath: MACHINES_PATH, host, port: Number(values.port ?? process.env.FLEETBOARD_PORT ?? 8787) });

  const stopDiscovery = values.local || values["no-discovery"] ? null : discover(hub.address, hub.port);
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
  const address = host === "127.0.0.1" || open ? local : "http://" + (host.includes(":") ? "[" + host + "]" : host) + ":" + hub.port;
  console.log(`  Display    ${address}`);
  for (const other of others) console.log(`             ${other}  (from other devices)`);
  if (hub.setup) {
    console.log(`  Set up     ${address}/link.html   Setup code: ${hub.setup}`);
  } else {
    console.log(`  Link once  ${address}/#link=${hub.shortcut}  (valid for 10 minutes)`);
  }
  console.log(`  Manage     ${address}/manage.html`);
  console.log(`  Preview    ${address}/?demo  (made-up machines)`);
  console.log(`  Themes     ${themes.join(", ")}`);
  console.log(`             Preview a theme with ?demo&theme=<name>.\n`);

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      stopDiscovery?.();
      void hub.close().then(() => process.exit(0));
    });
  }
}

async function promptUser(): Promise<void> {
  let hidden = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!hidden) process.stdout.write(chunk);
      done();
    },
  });
  const prompt = createInterface({ historySize: 0, input: process.stdin, output, terminal: process.stdin.isTTY === true });
  const ask = async (question: string, secret = false) => {
    const answer = prompt.question(question);
    hidden = secret;
    try {
      const value = await answer;
      return secret ? value : value.trim();
    } finally {
      if (secret) {
        hidden = false;
        process.stdout.write("\n");
      }
    }
  };

  try {
    if (command === "password") {
      const password = await ask("New owner password: ", true);
      if (password !== await ask("Confirm password: ", true)) throw new Error("Passwords did not match.");
      await changePassword(password);
      console.log("Password updated. Sign in again on your phone.");
      return;
    }
    const url = (values.url ?? (await ask("Address of the T3 Code machine (such as http://mac-mini.local:3773): "))).replace(/\/+$/, "");
    if (!/^https?:\/\//.test(url)) throw new Error("Enter an HTTP or HTTPS address.");
    const name = values.name ?? (process.stdin.isTTY ? await ask("Name to show on the wall (Enter for the machine's own): ") : "");
    console.log(
      "\nOn that machine, make a read-only token. It can read thread summaries and load, and cannot\n" +
        "send messages, approve requests or open terminals:\n\n" +
        "  t3 auth session issue --scope orchestration:read --ttl 365d --label fleetboard --token-only\n",
    );
    const token = await ask("Paste the token (it stays hidden): ", true);
    if (!token) throw new Error("No token given.");

    console.log("Checking the connection ...");
    await updateMachine("add", { url, name, token });
    console.log("Machine added. The wall will update automatically.");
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
  if (values.thumbnails) {
    for (const theme of await listThemes(true)) {
      await shoot(theme.id, [{ name: "thumb", query: "demo", width: 1920, height: 1080, scale: 0.25 }], theme.folder, true);
      console.log(theme.id);
    }
    return;
  }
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
const commands: Record<string, () => Promise<void>> = { start, add: promptUser, password: promptUser, themes, shot };

try {
  if (values.help) console.log(HELP);
  else if (values.version) console.log(await version());
  else if (commands[command]) await commands[command]();
  else throw new Error(`Unknown command "${command}". Run "fleetboard --help".`);
} catch (error) {
  console.error(error instanceof SyntaxError ? "Invalid JSON in the hub configuration." :
    error instanceof Error ? error.message : "Could not start Fleetboard.");
  process.exitCode = 1;
}
