import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

// The home folder is read when the module loads, so it is set before the import.
const home = await mkdtemp(join(tmpdir(), "fleetboard-test-"));
process.env.FLEETBOARD_HOME = home;
await mkdir(join(home, "themes/sample/fonts"), { recursive: true });
await writeFile(join(home, "themes/sample/theme.css"), ":root { --bg: red; }");
await writeFile(join(home, "themes/sample/fonts/face-400.woff2"), "font");
await writeFile(join(home, "themes/sample/notes.txt"), "private");
await writeFile(join(home, "machines.json"), '{"machines":[{"url":"http://x","token":"secret"}]}');
// A theme of the owner's with the name of a built-in one.
await mkdir(join(home, "themes/default"), { recursive: true });
await writeFile(join(home, "themes/default/theme.css"), ":root { --bg: blue; }");

const { listThemes, staticFile, resolveTheme } = await import("../src/static.ts");

test("the home screen app opens the wall and serves every icon at its advertised size", async () => {
  const wall = String((await staticFile("/"))?.body);
  assert.match(wall, /rel="manifest" href="\/manifest.webmanifest"/);
  assert.match(wall, /rel="apple-touch-icon" sizes="180x180" href="\/icon-180.png"/);
  const file = await staticFile("/manifest.webmanifest");
  assert.equal(file?.type, "application/manifest+json");
  const manifest = JSON.parse(String(file.body));
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.display, "standalone");
  const sizes = new Set();
  for (const icon of [...manifest.icons, { src: "/icon-180.png", sizes: "180x180" }]) {
    const image = await staticFile(icon.src);
    assert.equal(image?.type, "image/png");
    assert.ok(Buffer.isBuffer(image.body));
    assert.equal(icon.sizes, `${image.body.readUInt32BE(16)}x${image.body.readUInt32BE(20)}`);
    sizes.add(icon.sizes);
  }
  assert.ok(sizes.has("192x192") && sizes.has("512x512"));
});

test("pspsps comes after built-in and custom themes", async () => {
  assert.equal((await listThemes()).at(-1)?.id, "pspsps");
});

test("a folder dropped into the home themes folder is served as a theme", async () => {
  const css = await staticFile("/themes/sample/theme.css");
  assert.equal(String(css?.body), ":root { --bg: red; }");
  assert.match(css?.type ?? "", /^text\/css/);
  assert.equal((await staticFile("/themes/sample/fonts/face-400.woff2"))?.type, "font/woff2");
  assert.equal(await staticFile("/themes/sample/fonts/missing-400.woff2"), null);

  const listed = (await listThemes()).find((theme) => theme.id === "sample");
  assert.deepEqual(listed, { id: "sample", folder: join(home, "themes/sample"), builtIn: false, thumbnail: false });
});

test("a theme without a script answers with an empty one, and an unknown theme with nothing", async () => {
  const script = await staticFile("/themes/sample/theme.js");
  assert.equal(script?.body, "");
  assert.match(script?.type ?? "", /^text\/javascript/);
  assert.equal(await staticFile("/themes/nope/theme.js"), null);
  assert.equal(await staticFile("/themes/nope/theme.css"), null);
});

test("the owner's theme wins over a built-in one of the same name", async () => {
  assert.equal(String((await staticFile("/themes/default/theme.css"))?.body), ":root { --bg: blue; }");
  const themes = await listThemes();
  assert.equal(themes.filter((theme) => theme.id === "default").length, 1);
  assert.equal(themes.find((theme) => theme.id === "default")?.builtIn, false);
});

test("retired theme redirects replace only the theme and preserve wall options", async t => {
  const { fixture } = await import("./helpers.ts");
  const { root } = await fixture(t);
  for (const [from, to] of [
    ["/?theme=studio&tv&primary=Office+PC", "/?theme=default&tv&primary=Office%20PC"],
    ["/?theme=terminal-neon&theme=studio&demo", "/?theme=terminal&demo"],
  ]) {
    const res = await fetch(root + from, { redirect: "manual" });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), to);
  }
});

test("a retired theme has the same replacement on the wall and in the picker", async t => {
  const { fixture } = await import("./helpers.ts");
  const { readStore, savePrivate } = await import("../src/store.ts");
  const { owner, client, install, storePath } = await fixture(t);
  await install();
  const wall = client();
  const { data } = await wall("link/start", {});
  await owner("link/approve", { code: data.code, name: "TV" });
  const store = readStore(storePath);
  store.displays[0]!.theme = "terminal-neon";
  savePrivate(storePath, store);
  assert.equal((await wall<{ display: { theme: string } }>("state")).data.display.theme, "terminal");
  assert.equal((await owner<{ displays: { theme: string }[] }>("manage")).data.displays[0]!.theme, "terminal");
});

test("the default theme is split-pane", async () => {
  assert.equal(await resolveTheme(), "split-pane");
  assert.equal(await resolveTheme(""), "split-pane");
});

test("a custom theme can reuse a retired name", async () => {
  assert.equal(await resolveTheme("studio"), "default");
  assert.equal(await resolveTheme("graphite"), "default");
  await mkdir(join(home, "themes/graphite"));
  await writeFile(join(home, "themes/graphite/theme.css"), ":root { --bg: grey; }");
  assert.equal(await resolveTheme("graphite"), "graphite");
  assert.equal(await resolveTheme("graphite", true), "default");
});

test("a request cannot reach past a theme's own files", async () => {
  for (const path of [
    "/themes/sample/notes.txt",
    "/themes/sample/../../machines.json",
    "/themes/../machines.json",
    "/themes/sample/fonts/../theme.css",
    "/themes/sample/fonts/../../../machines.json",
    "/machines.json",
  ]) {
    assert.equal(await staticFile(path), null, path);
  }
});
