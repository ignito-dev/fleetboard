# Fleetboard on TV

## Start a hub with TV discovery

The TV apps need the hub from this checkout for discovery and older browser support.
The published 0.1.0 hub predates both features. Use Node 24 or newer.

```sh
npm ci
npm pack
npx --package=./fleetboard-0.2.0-tv.1.tgz fleetboard
```

Open **Manage** at the address the terminal prints. Set up the owner and add machines.
Keep the hub and TV on the same trusted network. If the port is busy, append
`--port 8788` or another free port. Run one discovery-enabled hub per LAN.

1. Launch Fleetboard on the TV. Check the address before selecting **Open wall**.
   If the hub isn’t listed, choose **Enter address** and use its LAN address and port.
2. Scan the QR code with a phone. Check the address and code, name the TV and choose **Link TV**.
3. In **Manage → Displays**, choose a theme and main machine. **Unlink display**
   revokes access. Forgetting an address on the TV alone does not revoke a display.

The TV remembers the hub. If the hub moves, use the TV settings to find it again.

## Android TV, Fire TV and tablets

Use JDK 17 or 21, Android SDK Platform 36 and Build Tools 35.0.0.
Set `ANDROID_HOME` to the SDK directory.

```sh
cd apps/android
./gradlew assembleDebug
```

Sideload `app/build/outputs/apk/debug/app-debug.apk` on an Android TV or an
Android-based Fire OS device. [Vega OS](https://developer.amazon.com/docs/adbt/port-fire-os-app-to-vega)
uses a different application format. Use an up-to-date WebView.

**Menu** or **Back** opens hub settings. On a touch device, long-press the wall.
Tablets use the display name and password form. TVs use QR pairing.

Android sends a short UDP broadcast on port 8787. The sender’s IP and advertised
HTTP port identify the hub. Android emulators use the host locator via `10.0.2.2`
because the emulator network does not forward broadcasts. For phone pairing in an
emulator, enter the computer’s LAN address manually so the phone can reach it.

## Samsung The Frame LS03T

The widget targets [Tizen 5.5](https://developer.samsung.com/smarttv/develop/specifications/tv-model-groups.html).
Use Tizen Studio with the TV extension, Samsung Certificate Extension and a compatible
Java runtime. Put the Tizen CLI on PATH or set `TIZEN` to the executable.

1. Enable Developer Mode on the TV and connect it in Tizen Studio Device Manager.
2. [Create a Samsung TV certificate profile](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html)
   and add the connected TV’s DUID to the distributor certificate. Keep signing files private.
3. From the repository root, substitute your profile name and connected TV target.

```sh
TIZEN_PROFILE="My TV profile" node apps/samsung/build.mjs
cd apps/samsung/build
tizen install -n Fleetboard.wgt -t "My TV target"
```

Without a profile the build produces `Fleetboard-unsigned.wgt` for inspection only.
Press **Return** or **OK** on the wall to open hub settings. Use the arrows and
**OK** to select an action.

The widget looks up `fleetboard.local` over mDNS (UDP 5353) and reads the hub
address from TCP 18787. If the TV cannot resolve local names, use manual entry
or set `FLEETBOARD_TV_HUB` to your LAN URL when building. That hint is embedded
only in the local widget. Avoid sharing a widget containing a private address.

## Network settings

Allow the hub’s HTTP port and the discovery ports on the trusted LAN. On macOS
allow Node under **Privacy & Security → Local Network**. Guest Wi-Fi and separate
VLANs may block discovery. Use manual entry for reverse proxies and HTTPS.

`--no-discovery` disables the UDP responder, mDNS and the extra locator listener.
The main hub still identifies itself to apps given its address. `--local` also
restricts the hub to the computer running it. Discovery never links a display.
