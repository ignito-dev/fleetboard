import assert from "node:assert/strict";
import { test } from "node:test";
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
    for (const route of ["machines/add", "machines/edit", "machines/remove", "displays/edit", "displays/unlink"]) {
      assert.equal((await user("manage/" + route, {})).status, 401);
    }
  }
  const { displays } = (await owner<Admin>("manage")).data;
  const id = displays[0]!.id;
  assert.deepEqual(Object.keys(displays[0]!).sort(), ["id", "lastSeen", "name", "primary", "theme"]);
  assert.equal((await owner("manage/displays/edit", { id, name: "Den", theme: "terminal" })).status, 200);
  await restart();
  assert.equal((await a<State>("state")).data.display.theme, "terminal");
  assert.equal((await b<State>("state")).data.display.theme, "default");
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
