# Fleetboard on TV

[Start the hub](../README.md#1-start-the-hub) with `npx fleetboard` (0.2.0 or later).
Keep the TV, phone and hub on the same trusted network. For a quick test, open the
hub address with `/?tv` at the end in your TV browser.

## Android TV and Fire TV

[Download the signed APK](https://github.com/ignito-dev/fleetboard/releases/download/v0.2.0/fleetboard-0.2.0.apk)
and sideload it on Android TV, Fire OS or an Android tablet. If your TV is connected
to ADB, run `adb install -r fleetboard-0.2.0.apk` from your downloads folder.
Fire TV devices running Vega OS need a different app.

[Link the TV](#link-the-tv). Press **Menu** or **Back** to change hubs. On a tablet,
sign in with the owner password and long-press the wall to open settings.

## Build from source

Start each build from the repository root.

```sh
git clone https://github.com/ignito-dev/fleetboard.git
cd fleetboard
```

### Android TV and Fire TV debug build

Use JDK 17 or 21 and the Android SDK with Platform 36, Build Tools 35.0.0 and
Platform Tools. Set `ANDROID_HOME` to the SDK folder.

```sh
cd apps/android
./gradlew assembleDebug
```

The APK is at `app/build/outputs/apk/debug/app-debug.apk`. To install it on a TV
already connected to ADB, run this from the same folder.

```sh
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Switching between the debug build and signed release requires uninstalling the
previous app and linking the display again.

### Samsung Tizen

The widget targets Tizen 5.5 and was tested on The Frame LS03T.

1. Install Tizen Studio with the TV and Samsung Certificate extensions. Put `tizen` on your PATH.
2. Enable Developer Mode on the TV and connect it in Device Manager.
3. [Create a Samsung TV certificate profile](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html)
   with your TV’s DUID. Keep the certificate private.
4. Use Node.js 24 or later and replace the profile and target names below.

```sh
TIZEN_PROFILE="My TV profile" node apps/samsung/build.mjs
cd apps/samsung/build
tizen install -n Fleetboard.wgt -t "My TV target"
```

To check the build without signing, run `node apps/samsung/build.mjs` with `zip`
installed. This creates `Fleetboard-unsigned.wgt` for inspection only. If the CLI
reports a missing `javax.xml.bind` class, use a Java runtime with JAXB support.

Press **Return** or **OK** on the wall to change hubs.

## Link the TV

1. Open Fleetboard, check the hub address and choose **Open wall**. If discovery
   fails, choose **Enter address** and use the URL marked **from other devices** in the hub terminal.
2. Scan the QR code with your phone. Check the code, name the TV and tap **Link TV**.
3. Use **Manage → Displays** to change the theme or unlink the TV.

If the hub runs on macOS, allow Node under **Privacy & Security → Local Network**.

## Have a different TV?

Give your coding agent the TV model and OS version. Try this prompt.

> Build a Fleetboard app for my [TV make, model and OS version]. Check which apps
> this TV supports. Use the examples at https://github.com/ignito-dev/fleetboard/tree/main/apps.
> Find the hub on my network, allow manual entry and remember the address. Open `/?tv` full screen
> for QR pairing. Reconnect after a hub restart and let me change hubs with the
> remote. Give me build and install steps for this model. If the TV only supports
> a browser, show me how to open the wall that way.
