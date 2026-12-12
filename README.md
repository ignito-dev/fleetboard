# Fleetboard

A read-only dashboard for your T3 Code machines. See which agents need input or
approval, what’s running, and how much CPU, memory and disk space each machine uses.

## 1. Start the hub

Run this on a computer with **Node.js 24 or later** that can reach your T3 Code machines.

```sh
npx fleetboard
```

Keep the terminal open. Follow **Preview** to try the wall with demo data, or
**Manage** to enter the setup code and create an owner password (10+ characters).

The hub serves HTTP on port `8787`. Use a trusted network or an HTTPS reverse proxy.
For access from this computer only, run `npx fleetboard --local`.

![Four demo machines on the Fleetboard wall in the split-pane theme, with two requests for attention, one failure and one idle laptop](docs/screenshots/wall.png)

## 2. Add your machines

Run this on **each T3 Code machine** to create a read-only token.

```sh
t3 auth session issue --scope orchestration:read --ttl 365d --label fleetboard --token-only
```

In **Manage → Add machine**, paste the machine’s address (e.g. `http://mini.local:3773`)
and token. Clear **Port** for a URL like `https://code.example.com`. Select **Add machine**.

Keep tokens private. They can read transcripts, even though Fleetboard only requests
summaries and load data.

## 3. Open the wall

Use **Open wall** on the hub or the address marked **from other devices** on another screen.

- **Phone, tablet or computer** — When prompted, name the display, enter the owner
  password and select **Link and open wall**. On mobile, tap the banner to add it to your home screen.
- **TV** — [Download the APK for Android TV or Fire TV (Fire OS)](https://github.com/ignito-dev/fleetboard/releases/download/v0.2.0/fleetboard-0.2.0.apk),
  follow the [TV guide for Samsung Tizen and other models](https://github.com/ignito-dev/fleetboard/blob/main/apps/README.md),
  or open `/?tv` in a TV browser. Scan the QR code with your phone and tap **Link TV**.

## 4. Customize the wall

Open `/manage`, select a linked display, choose its theme and main machine,
then **Save changes**. To build your own theme, follow the [theme guide](themes/README.md).

In **Manage → Graph history**, choose how long the hub keeps CPU, memory and worker
trends for every display. The default is one hour. Readings survive hub restarts.

![Three demo machines in the retro-dialup theme, with the Dev server above two smaller windows](docs/screenshots/retro-dialup.png)
