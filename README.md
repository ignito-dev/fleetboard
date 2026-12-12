# Fleetboard

Fleetboard shows what your T3 Code agents are doing across machines. Put the wall on a
TV or spare monitor and manage it from your phone. Each machine shows current threads,
CPU, memory, worker count and free disk space. The hub only reads from T3 Code.

## Start the hub

Use a computer that can reach all your T3 Code machines. It needs Node.js 24 or newer.
With the local 0.1.0 package, run this in the folder containing the tarball.

```sh
npx --package=./fleetboard-0.1.0.tgz fleetboard
```

Once Fleetboard is published on npm, the same command becomes `npx fleetboard`.
Keep the terminal open while the wall is running. To try a layout before adding machines,
open the printed **Preview** link. For three cards, open `/?demo=3`.

The hub listens on port 8787 on your network. If the port is taken, append `--port 8788`
to the command. Append `--local` to limit access to the hub computer. Fleetboard serves
plain HTTP. Use a trusted network, an encrypted private connection or a TLS reverse proxy
that preserves the Host header.

## Set up your phone

On your phone, use the address marked **from other devices** and add `/manage.html`.
For example, if the hub is at `http://192.168.1.20:8787`, open
`http://192.168.1.20:8787/manage.html`. On the hub computer, the printed **Manage**
link takes you straight there.

On first use, enter the setup code from the terminal and choose an owner password of at
least ten characters. Keep the setup code and any one-time links private. To reset the
password and sign out all owner sessions, run the hub command with `password` appended.

## Add machines

1. Run this command on each T3 Code machine to create a read token.

   ```sh
   t3 auth session issue --scope orchestration:read --ttl 365d --label fleetboard --token-only
   ```

2. On your phone, choose **Add machine**. Enter the T3 Code server address as seen
   from the hub and paste the token. Give it a short name if you like.
3. Tap **Add machine** to check the connection and save it. The wall updates
   automatically. Tap a machine to rename it, replace a rejected token or remove it.

For a machine on another host, use a LAN or Tailscale address that the hub can reach.
You can also add machines from the terminal by appending `add` to the hub command.

Read tokens can access transcripts even though Fleetboard only requests summaries and
load data. Keep them private. Revoke a token in T3 Code under **Settings → Sharing &
access**. The hub stores tokens in `~/.fleetboard/machines.json` and owner and display
settings in `~/.fleetboard/hub.json`. Running a new version with the same home folder
keeps these settings.

## Link a screen

1. Open the hub’s network address on the TV or tablet in a full-screen or kiosk browser.
2. Scan the QR code with your phone. If your phone reaches the hub at a different
   address, open `/link.html` there and enter the code on the display.
3. Sign in, check that the code matches, name the display and tap **Link display**.
   The wall appears automatically. Unused codes expire after ten minutes.

A linked display stays linked across restarts as long as the browser keeps its cookies.
After setup, the hub also prints a single-use link for a local display when it starts.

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
| `theme`   | `?theme=lamplight`      | Preview a theme by name                          |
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
| `retro-desk`    | A striped desktop with a menu bar and disk icons                  |
| `retro-dialup`  | A teal desktop with a talking floppy disk and the odd blue screen |
| `pspsps`        | A painted scene instead of cards; shows only failures and waiting |

### Make your own

Only install themes you trust. Their scripts run on the same origin as the owner pages.
A theme is a folder with a `theme.css` in it. Drop the folder into `~/.fleetboard/themes/`
and open the display with `?theme=<folder name>`: nothing to register, nothing to restart.
[themes/README.md](themes/README.md) is the guide, written so that a coding agent can build
a theme from it alone, and `fleetboard shot <theme>` screenshots a theme in every layout so
the agent can see its own work.

## Settings

| Option              | Environment         | Default                | Meaning                      |
| ------------------- | ------------------- | ---------------------- | ---------------------------- |
| `--port`            | `FLEETBOARD_PORT`   | `8787`                 | Port to listen on            |
| `--host`, `--local` | `FLEETBOARD_HOST`   | `0.0.0.0`              | Interface to listen on       |
|                     | `FLEETBOARD_HOME`   | `~/.fleetboard`        | Your machine list and themes |
|                     | `FLEETBOARD_CONFIG` | `<home>/machines.json` | Path to the machine list     |

A linked browser or signed-in owner can read the summary at `/api/state`.

## Development

```sh
npm ci                 # the hub has no dependencies at runtime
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
