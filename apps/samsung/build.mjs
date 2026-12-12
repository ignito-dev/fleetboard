// Build in a private staging directory. A site-specific address, if supplied,
// belongs in the sideloaded widget only, never in source control.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const output = join(root, "build");
const stage = join(output, "widget");
const tizen = process.env.TIZEN || "tizen";
const profile = process.env.TIZEN_PROFILE;
const hint = process.env.FLEETBOARD_TV_HUB;
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
for (const file of ["config.xml", "index.html", "icon.png", "launcher.css", "launcher.js", "hub.js"]) {
  copyFileSync(join(root, "widget", file), join(stage, file));
}
if (hint) {
  const url = new URL(hint);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      url.pathname !== "/" || url.search || url.hash || url.port === "0") {
    throw new Error("Use an HTTP or HTTPS hub address without a path or credentials.");
  }
  writeFileSync(join(stage, "hub.js"), "window.installHub = " + JSON.stringify(url.origin) + ";\n");
}
execFileSync(tizen, ["build-web", "--", stage], { stdio: "inherit" });
const built = join(stage, ".buildResult");
if (profile) {
  execFileSync(tizen, ["package", "-t", "wgt", "-s", profile, "-o", output, "--", built], { stdio: "inherit" });
} else {
  const archive = join(output, "Fleetboard-unsigned.wgt");
  rmSync(archive, { force: true });
  execFileSync("zip", ["-q", "-X", "-r", archive, "."], { cwd: built });
  console.log("Unsigned widget for inspection. Set TIZEN_PROFILE to sign for a TV.");
}
