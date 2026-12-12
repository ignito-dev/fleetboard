# Fleetboard

A wall display for your [T3 Code](https://github.com/pingdotgg/t3code) machines: what each
one is doing, which agents need you, and how loaded it is. A small hub connects to the
machines with read-only tokens and serves the display to any browser: a TV, a tablet, a
spare monitor.

## Start it

It needs Node 24 or newer, and nothing else.

```sh
npx fleetboard            # once it is published; from a checkout: npm install && npm start
```

Open the printed network address with `/manage.html` on your phone. On first use, enter
the setup code from the terminal and choose an owner password. Use `/?demo` to explore
the display with made-up machines.

```sh
npx fleetboard add        # add a machine to watch
npx fleetboard --local    # restrict access to this computer
npx fleetboard password   # reset the owner password and sign out all owner sessions
npx fleetboard --help
```

## Add a machine

Choose **Add machine** on your phone, enter the machine’s T3 Code address and paste
its read token. Fleetboard checks the connection before saving. The CLI command
`fleetboard add` does the same. Make the token on the T3 Code machine with

```sh
t3 auth session issue --scope orchestration:read --ttl 365d --label fleetboard --token-only
```

The token is listed under **Settings → Sharing & access** on that machine and can be revoked
there. The hub must be able to reach each address, so machines on other hosts need to accept
LAN or Tailscale connections. The wall updates automatically. Tap a machine on the
management page to rename it, replace a rejected token or remove it.

Machines are kept in `~/.fleetboard/machines.json`:

```json
{
  "machines": [
    { "url": "http://mac-mini.local:3773", "token": "<token from that machine>" },
    { "name": "Dev server", "url": "http://100.64.0.10:3773", "token": "<token from that machine>" }
  ]
}
```

`name` is optional; the machine's own label is used without it. A read token still covers
full transcripts on that machine, even though the hub only ever requests and serves
summaries. Treat the file like a password file; the hub creates it readable by you alone.

## Put it on a screen

On a TV or tablet, open the hub’s network address in a kiosk browser. Scan the QR code
on your phone, sign in, check the code matches the display, then name and approve it.
If the phone uses a different route to the hub, open `/link.html` on the address it can
reach and type the code. Unused codes expire after ten minutes. A linked display stays
linked across restarts. Subsequent starts print a single-use link for a local display.

The hub listens on the network by default and serves plain HTTP. Use a trusted network,
an encrypted private connection or a TLS reverse proxy that preserves the Host header.
Keep setup codes and startup links private. Only install themes you trust, as their scripts
run on the same origin as the owner pages.

A card's border is a quiet green while agents work on that machine. It turns amber and
breathes slowly when a thread waits on you, and turns red and beats twice when one failed.
An unreachable machine has a dashed, neutral border and dimmed readings. Trend lines cover
up to the last hour and start empty each time the hub starts.

### Display settings

Tap a display on `/manage.html` to name it, choose a theme, enlarge a main machine or
unlink it. Changes take effect within ten seconds. The address options below override
the linked display’s settings while present, so remove them after previewing a theme.

| Setting   | Example                 | Meaning                                          |
| --------- | ----------------------- | ------------------------------------------------ |
| `theme`   | `?theme=lamplight`      | A theme by name; leave out for the default       |
| `primary` | `?primary=Dev%20server` | A machine, by name, to show larger than the rest |
| `demo`    | `?demo=7`               | Made-up machines, that many, in every state      |

The cards always fill the screen, whatever the number of machines. Without a primary the
rows share the machines as evenly as they can, with the wider cards first. With one, it
takes the left half at full height and the others share the right. A card with less room
shows less: first the captions and thread context go, then the trend lines, and the
smallest cards keep only the four figures and the threads.

## Themes

`fleetboard themes` lists them. These ship with the hub:

| Theme           | What it is                                                        |
| --------------- | ----------------------------------------------------------------- |
| `default`       | Dark and neutral, in the manner of the T3 Code app                |
| `graphite`      | A second calm dark theme, with coloured trend lines               |
| `terminal`      | A system monitor in a terminal, names cut into the card borders   |
| `split-pane`    | Terminal multiplexer panes with a status line at the bottom       |
| `terminal-neon` | A denser terminal with segmented meters                           |
| `dispatch`      | Light, for bright rooms: buff slips on a grey-green board         |
| `lamplight`     | Evening: a serif almanac on plum                                  |
| `hifi`          | Evening: a 1970s hi-fi receiver                                   |
| `studio`        | Dark graphite with one recessed bay of readings per card          |
| `retro-desk`     | A striped desktop with a menu bar and disk icons                                                |
| `retro-dialup` | A teal desktop with a talking floppy disk and the odd blue screen    |
| `pspsps`        | A painted scene instead of cards; shows only failures and waiting |

### Make your own

A theme is a folder with a `theme.css` in it. Drop the folder into `~/.fleetboard/themes/`
and open the display with `?theme=<folder name>`: nothing to register, nothing to restart.
[themes/README.md](themes/README.md) is the guide, written so that a coding agent can build
a theme from it alone, and `fleetboard shot <theme>` screenshots a theme in every layout so
the agent can see its own work.

## Settings

| Option              | Environment          | Default                       | Meaning                        |
| ------------------- | -------------------- | ----------------------------- | ------------------------------ |
| `--port`            | `FLEETBOARD_PORT`    | `8787`                        | Port to listen on              |
| `--host`, `--local`   | `FLEETBOARD_HOST`    | `0.0.0.0`                     | Interface to listen on         |
|                     | `FLEETBOARD_HOME`    | `~/.fleetboard`               | Your machine list and themes   |
|                     | `FLEETBOARD_CONFIG`  | `<home>/machines.json`        | Path to the machine list       |

A linked browser or signed-in owner can read the summary at `/api/state`.

## Status

The hub includes owner sign-in, display linking, phone management, an hour of load
history, the wall display and its themes, and the `fleetboard` command.

The npm release, container image and Android app are still planned.

## Development

```sh
npm install            # type checker only; the hub has no dependencies at runtime
npm run check
npm test
npm start              # the hub, straight from src/
npm run shot -- lamplight
npm pack               # builds dist/ and makes the tarball that npx runs
```

## Compatibility

The hub speaks T3 Code's orchestration protocol 2 (server 0.1.15). The types it reads are in
`src/t3/wire.ts`, and the status rules in `src/t3/status.ts` are ported from T3 Code's own
thread list. A machine on a different protocol version shows as `incompatible` instead of
being misread.
