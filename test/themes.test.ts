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

const { listThemes, staticFile } = await import("../src/static.ts");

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
