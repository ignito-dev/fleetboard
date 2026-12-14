import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, statSync } from "node:fs";
import { SAMPLE_INTERVAL_MS } from "../src/history.ts";
import { OFFLINE_HIDE_MS } from "../src/summary.ts";
import { fixture } from "./helpers.ts";
import { machineServer } from "./machine-server.ts";
import { loadMachines } from "../src/machines.ts";

type State = { machines: { name: string }[]; display: { theme: string; primary: string } };
type Admin = { displays: { id: string; name: string }[] };

test("owner alone can manage, settings are per display and revocation is immediate", async t => {
  const { owner, client, install, restart } = await fixture(t);
  await install();
  const a = client(), b = client();
  for (const [wall, name] of [[a, "Kitchen"], [b, "Office"]] as const) {
    const { data } = await wall("link/start", {});
    await owner("link/approve", { code: data.code, name });
  }
  for (const user of [a, client()]) {
    assert.equal((await user("manage")).status, 401);
    for (const route of ["history", "machines/add", "machines/edit", "machines/remove", "displays/edit", "displays/unlink"]) {
      assert.equal((await user("manage/" + route, {})).status, 401);
    }
  }
  const { displays } = (await owner<Admin>("manage")).data;
  const id = displays[0]!.id;
  assert.deepEqual(Object.keys(displays[0]!).sort(), ["id", "lastSeen", "name", "primary", "theme"]);
  assert.equal((await owner("manage/displays/edit", { id, name: "Den", theme: "terminal" })).status, 200);
  await restart();
  assert.equal((await a<State>("state")).data.display.theme, "terminal");
  assert.equal((await b<State>("state")).data.display.theme, "split-pane");
  assert.equal((await owner("manage/displays/unlink", { id })).status, 200);
  assert.equal((await a("state")).status, 401);
  assert.equal((await b("state")).status, 200);
});

test("machine credentials are checked before adding or replacing and kept private", async t => {
  const { owner, client, install, machinePath } = await fixture(t);
  const server = await machineServer();
  t.after(server.close);
  const { url, token } = server;
  await install();
  const wall = client();
  const { data } = await wall("link/start", {});
  await owner("link/approve", { code: data.code, name: "TV" });
  assert.equal((await owner("manage/machines/add", { url, token: "bad" })).status, 400);
  assert.equal(loadMachines(machinePath).length, 0);
  assert.equal((await owner("manage/machines/add", { url, token, name: "Kitchen" })).status, 200);
  const id = loadMachines(machinePath)[0]!.id;
  const admin = (await owner<Admin>("manage")).data;
  assert.ok(!JSON.stringify(admin).includes(token));
  const screen = { id: admin.displays[0]!.id, name: "TV", theme: "default", primary: id };
  await owner("manage/displays/edit", screen);
  assert.equal((await owner("manage/machines/edit", { id, token: "bad" })).status, 400);
  assert.ok(loadMachines(machinePath)[0]!.token === token);
  assert.equal((await owner("manage/machines/edit", { id, name: "Office" })).status, 200);
  const state = (await wall<State>("state")).data;
  assert.ok(!JSON.stringify(state).includes(token));
  assert.equal(state.machines[0]!.name, "Office");
  assert.equal(state.display.primary, id);
  assert.equal((await owner("manage/machines/remove", { id })).status, 200);
  const empty = (await wall<State>("state")).data;
  assert.deepEqual(empty.machines, []);
  assert.equal(empty.display.primary, "");
});

test("old links redirect to clean URLs and Manage still requires owner sign-in", async t => {
  const { root } = await fixture(t);
  for (const [from, to] of [
    ["/link.html?manage", "/link?manage"], ["/manage.html", "/manage"], ["/index.html?tv", "/?tv"],
    ["/manage", "/link?manage"],
    ["/index.html?tag=a%26b&tag=c", "/?tag=a%26b&tag=c"],
  ]) {
    const res = await fetch(root + from, { redirect: "manual" });
    assert.equal(res.headers.get("location"), to);
  }
  assert.equal((await fetch(root + "/link")).status, 200);
  assert.equal((await fetch(root + "/history.json")).status, 404);
});

test("the hub samples without a display, restores on restart and trims saved readings immediately", async t => {
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now: Date.now() });
  const { owner, install, restart, storePath, machinePath } = await fixture(t);
  const server = await machineServer();
  t.after(server.close);
  await install();
  const settings = async () => (await owner<{ historyMinutes: number }>("manage")).data;
  assert.equal((await settings()).historyMinutes, 60);
  for (const minutes of [0, -1, "60", 1500, null]) {
    assert.equal((await owner("manage/history", { minutes })).status, 400);
  }
  assert.equal((await owner("manage/machines/add", { url: server.url, token: server.token })).status, 200);
  const { id } = loadMachines(machinePath)[0]!;
  const trend = async () => (await owner<{ machines: { history: { t: number[] } }[] }>("state")).data.machines[0]!.history;
  for (let i = 0; i < 245; i++) t.mock.timers.tick(SAMPLE_INTERVAL_MS);
  const full = await trend();
  assert.equal(full.t.length, 240);
  const file = storePath + ".history.json";
  assert.equal(statSync(file).mode & 0o777, 0o600);
  const raw = readFileSync(file, "utf8");
  assert.ok(!raw.includes(server.url) && !raw.includes(server.token));
  await restart();
  assert.deepEqual(await trend(), full);
  assert.equal((await owner("manage/history", { minutes: 15 })).status, 200);
  assert.deepEqual((await trend()).t, full.t.slice(-60));
  await restart();
  assert.equal((await settings()).historyMinutes, 15);
  await owner("manage/history", { minutes: 120 });
  assert.deepEqual((await trend()).t, full.t.slice(-60));
  await owner("manage/machines/remove", { id });
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), {});
});

test("an offline machine stays on the wall for five minutes, then hides while staying in Manage", async t => {
  const { owner, install } = await fixture(t);
  const server = await machineServer();
  let closed = false;
  t.after(() => { if (!closed) server.close(); });
  await install();
  assert.equal((await owner("manage/machines/add", { url: server.url, token: server.token, name: "Laptop" })).status, 200);

  const pollState = async () => (await owner<{ configuredMachines: number; machines: { name: string; phase: string }[] }>("state")).data;
  for (let i = 0; i < 40 && (await pollState()).machines[0]?.phase !== "online"; i++) {
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.equal((await pollState()).machines[0]?.phase, "online");

  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  server.close();
  closed = true;
  for (let i = 0; i < 40 && (await pollState()).machines[0]?.phase !== "offline"; i++) {
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.equal((await pollState()).machines[0]?.phase, "offline");

  t.mock.timers.tick(OFFLINE_HIDE_MS - 1000);
  const stillVisible = await pollState();
  assert.equal(stillVisible.machines.length, 1);
  assert.equal(stillVisible.configuredMachines, 1);

  t.mock.timers.tick(1000);
  const hidden = await pollState();
  assert.equal(hidden.machines.length, 0);
  assert.equal(hidden.configuredMachines, 1);

  const admin = (await owner<{ machines: { name: string; phase: string }[] }>("manage")).data;
  assert.equal(admin.machines.length, 1);
  assert.equal(admin.machines[0]!.phase, "offline");
});
