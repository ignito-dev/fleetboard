import assert from "node:assert/strict";
import { test } from "node:test";
import { addressAnswer, interfaces, reply } from "../src/discover.ts";
import { startHub } from "../src/hub.ts";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";

test("discovery replies identify the requested hub port and echo only valid challenges", () => {
  const challenge = "0123456789abcdef";
  const query = "FLEETBOARD FIND 1 " + challenge;
  assert.equal(reply(Buffer.from(query), 9901), "FLEETBOARD 1 " + challenge + " 9901");
  for (const wrong of ["", "FLEETBOARD", query + "!", query.slice(1), query.replace(" 1 ", " 2 ")]) {
    assert.equal(reply(Buffer.from(wrong), 9901), null);
  }
  assert.deepEqual(interfaces("127.0.0.1"), []);
  assert.deepEqual(interfaces("::1"), []);
});

test("mDNS only responds to questions about fleetboard.local", () => {
  const q = Buffer.from("abcd000000010000000000000a666c656574626f617264056c6f63616c0000010001","hex");
  const ip = "192.0.2.4";
  const answer = addressAnswer(q, ip, true)!;
  assert.equal(answer.readUInt16BE(0), 0xabcd);
  assert.deepEqual(answer.subarray(-4), Buffer.from([192, 0, 2, 4]));
  assert.equal(addressAnswer(answer, ip, false), null);
  const multicast = addressAnswer(q, ip, false)!;
  assert.equal(multicast.readUInt16BE(0), 0);
  assert.equal(multicast.readUInt16BE(6), 1);
  for (let i = 0; i < q.length; i++) assert.equal(addressAnswer(q.subarray(0, i), ip, true), null);
  q[13] = 0;
  assert.equal(addressAnswer(q, ip, false), null);
});

test("the TV locator returns only the address and port, with no access to the wall", async t => {
  const hub = await startHub({ host: "127.0.0.1", port: 0, machines: [], storePath: join(tmpdir(),randomUUID()) });
  t.after(() => hub.close());
  const root = "http://127.0.0.1:" + hub.port;
  const res = await fetch(root + "/.well-known/fleetboard");
  assert.deepEqual(await res.json(), { fleetboard: 1, address: "127.0.0.1", port: hub.port });
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
  const state = await fetch(root + "/api/state");
  assert.equal(state.status, 401);
  assert.equal(state.headers.has("access-control-allow-origin"), false);
});

test("TV linking preserves same-origin requests and rejects an opaque origin", async t => {
  const hub = await startHub({ host: "127.0.0.1", port: 0, machines: [], storePath: join(tmpdir(), randomUUID()) });
  t.after(() => hub.close());
  const root = "http://127.0.0.1:" + hub.port;
  const wall = await fetch(root + "/?tv&samsung");
  assert.equal(wall.headers.get("referrer-policy"), "same-origin");
  const start = (origin: string) => fetch(root + "/api/link/start", {
    method: "POST", headers: { origin, "content-type": "application/json" }, body: "{}",
  });
  assert.equal((await start("null")).status, 403);
  assert.equal((await start(root)).status, 200);
});
