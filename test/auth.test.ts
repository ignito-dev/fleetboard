import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { test } from "node:test";
import { changePassword } from "../src/auth.ts";
import { readStore, savePrivate } from "../src/store.ts";
import { fixture } from "./helpers.ts";

test("only the hub page can set up the owner, who can sign in and out", async t => {
  const { owner, client, password, setup, install, storePath } = await fixture(t);
  assert.equal((await owner("state")).status, 401);
  assert.equal((await owner("setup", { password, code: setup }, "https://elsewhere.invalid")).status, 403);
  assert.equal((await owner("setup", { password, code: "incorrect" })).status, 403);
  assert.equal((await install()).status, 200);
  assert.equal((await install()).status, 403);
  assert.equal(statSync(storePath).mode & 0o777, 0o600);
  assert.ok(!readFileSync(storePath, "utf8").includes(password));
  assert.equal((await owner("state")).status, 200);
  await owner("logout", {});
  assert.equal((await owner("state")).status, 401);
  assert.equal((await client()("session", { password })).status, 200);
  await owner("session", { password });
  await changePassword(password + "!", storePath);
  assert.equal((await owner("state")).status, 401);
  assert.equal((await owner("session", { password })).status, 401);
});

test("direct sign-in links one named display without granting management access", async t => {
  const { owner, client, install, password, restart } = await fixture(t);
  await install();
  const browser = client();
  const details = { name: " Desk ", password };
  assert.equal((await browser("link/password", { ...details, name: " " })).status, 400);
  assert.equal((await browser("link/password", { ...details, password: "incorrect" })).status, 401);
  assert.equal((await browser("state")).status, 401);
  assert.equal((await browser("link/password", details)).status, 200);
  assert.equal((await browser("link/password", details)).status, 200);
  assert.equal((await browser("manage")).status, 401);
  const { displays } = (await owner<{ displays: { name: string; id: string }[] }>("manage")).data;
  assert.deepEqual(displays.map(d => d.name), ["Desk"]);
  await restart();
  assert.equal((await browser("state")).status, 200);
  assert.equal((await owner("manage/displays/unlink", { id: displays[0]!.id })).status, 200);
  assert.equal((await browser("state")).status, 401);
});

test("direct sign-in retires an outstanding TV code in the same browser", async t => {
  const { owner, client, install, password } = await fixture(t);
  await install();
  const browser = client();
  const { data } = await browser("link/start", {});
  assert.equal((await browser("link/password", { name: "Tablet", password })).status, 200);
  assert.equal((await owner("link/approve", { code: data.code, name: "TV" })).status, 400);
  assert.equal((await browser("state")).status, 200);
});

test("two displays link independently, survive restart and lose access on revocation", async t => {
  const { client, owner, install, restart, storePath } = await fixture(t);
  await install();
  const a = client(), b = client();
  const [first, second] = await Promise.all([a("link/start", {}), b("link/start", {})]);
  const code = first.data.code;
  assert.match(code, /^[A-Z2-9]{8}$/);
  assert.notEqual(code, second.data.code);
  const approve = { code, name: "TV" };
  assert.equal((await a("link/approve", approve)).status, 401);
  assert.equal((await a("state")).status, 401);
  assert.equal((await owner("link/approve", approve)).status, 200);
  assert.equal((await owner("link/approve", approve)).status, 400);
  assert.equal((await a("state")).status, 200);
  assert.equal((await b("state")).status, 401);
  await owner("link/approve", { code: second.data.code, name: "Tablet" });
  const token = await restart();
  assert.equal((await a("state")).status, 200);
  assert.equal((await b("state")).status, 200);
  assert.equal((await client()("link/redeem", { token })).status, 200);
  assert.equal((await client()("link/redeem", { token })).status, 400);
  const store = readStore(storePath);
  store.displays.shift();
  savePrivate(storePath, store);
  assert.equal((await a("state")).status, 401);
  assert.equal((await b("state")).status, 200);
});

test("link expires after ten minutes and repeated wrong codes or passwords are limited", async t => {
  const { client, owner, install } = await fixture(t);
  await install();
  const { data } = await client()("link/start", {});
  t.mock.timers.enable({ apis: ["Date"], now: data.expires });
  const approve = () => owner("link/approve", { code: data.code, name: "TV" });
  assert.equal((await approve()).status, 400);
  for (let i = 0; i < 4; i++) await approve();
  assert.equal((await approve()).status, 429);
  for (let i = 0; i < 5; i++) {
    const route = i % 2 ? "link/password" : "session";
    assert.equal((await client()(route, { name: "Desk", password: "wrong" })).status, 401);
  }
  assert.equal((await client()("session", { password: "wrong" })).status, 429);
  t.mock.timers.tick(60000);
  assert.equal((await approve()).status, 400);
});
