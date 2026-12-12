import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { loadMachines } from "../src/machines.ts";
import { startHub } from "../src/hub.ts";
import { randomUUID } from "node:crypto";

export async function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "fleetboard-"));
  const storePath = join(dir, "hub.json");
  const machinePath = join(dir, "machines.json");
  const options = { machines: [], storePath, machinePath, host: "127.0.0.1", port: 0 };
  let hub = await startHub(options);
  t.after(async () => {
    await hub.close();
    rmSync(dir, { recursive: true, force: true });
  });
  function client() {
    let cookie = "";
    return async <T = { code: string; expires: number }>(path: string, body?: object, origin?: string) => {
      const url = "http://127.0.0.1:" + hub.port;
      const res = await fetch(url + "/api/" + path, {
        headers: { cookie, origin: origin ?? url, "content-type": "application/json" },
        ...(body && { method: "POST", body: JSON.stringify(body) }),
      });
      const set = res.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0]!;
      return { status: res.status, data: await res.json() as T };
    };
  }
  const password = randomUUID();
  const owner = client();
  return {
    client, owner, password, storePath, machinePath, setup: hub.setup,
    get root() { return "http://127.0.0.1:" + hub.port; },
    install: () => owner("setup", { code: hub.setup, password }),
    async restart() {
      await hub.close();
      hub = await startHub({ ...options, machines: loadMachines(machinePath) });
      return hub.shortcut;
    },
  };
}
