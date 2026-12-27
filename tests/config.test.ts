import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { createInitialAdministrator } from "../src/initial-administrator.js";
import { administrator, openTestDb } from "./helpers.js";

/** Signs in with a cookie from the given origin and returns the status. */
async function statusOfLogin(env: NodeJS.ProcessEnv, origin: string) {
  const db = openTestDb();
  await createInitialAdministrator(db, administrator);
  const { username, password } = administrator;
  const res = await request(createApp(db, loadConfig(env)))
    .post("/login")
    .set("Origin", origin)
    .send({ username, password });
  return res.status;
}

describe("PUBLIC_ORIGIN", () => {
  it.each([
    [{ PUBLIC_ORIGIN: "https://shop.example" }, "https://shop.example"],
    [{ PUBLIC_ORIGIN: "http://localhost:5173" }, "http://localhost:5173"],
    [{}, "http://localhost:3000"],
    [{ PORT: "8080" }, "http://localhost:8080"],
    // Browsers leave out the default port.
    [{ PORT: "80" }, "http://localhost"],
  ])("with %j allows cookies from %s", async (env, origin) => {
    expect(await statusOfLogin(env, origin)).toBe(204);
  });

  it.each([
    "",
    "shop.example",
    "https://shop.example/",
    "https://shop.example/app",
    "https://shop.example:443",
    "https://Shop.example",
    "ftp://shop.example",
    "null",
  ])("rejects %j, which no browser sends as an origin", (value) => {
    expect(() => loadConfig({ PUBLIC_ORIGIN: value })).toThrow(
      /^PUBLIC_ORIGIN must be /,
    );
  });
});

describe("TRUSTED_PROXY", () => {
  /** Whether the client address comes from the header of a local proxy. */
  async function trustsLocalProxy(env: NodeJS.ProcessEnv) {
    const app = createApp(openTestDb(), loadConfig(env));
    const statuses = [];
    for (let i = 0; i < 11; i++) {
      const res = await request(app)
        .post("/login")
        .set("X-Forwarded-For", `203.0.113.${i}`)
        .send({ username: "nobody", password: "wrong", mode: "bearer" });
      statuses.push(res.status);
    }
    return statuses.at(-1) === 401;
  }

  it.each([
    [{}, true],
    [{ TRUSTED_PROXY: "loopback" }, true],
    [{ TRUSTED_PROXY: "10.0.0.1, 127.0.0.0/8" }, true],
    [{ TRUSTED_PROXY: "10.0.0.1" }, false],
    [{ TRUSTED_PROXY: "uniquelocal,fd00::/8" }, false],
  ])("with %j trusts a local proxy: %s", async (env, expected) => {
    expect(await trustsLocalProxy(env)).toBe(expected);
  });

  it.each([
    "",
    "true",
    // Express would read a number of proxies as an address.
    "1",
    "proxy.example",
    "10.0.0.1,",
    "10.0.0.0/33",
    "10.0.0.0/0",
    "10.0.0.0/x",
    "fd00::/129",
    "loopback/8",
    // Express rejects these or never matches them.
    "::1.2.3.4",
    "::ffff:10.0.0.0/8",
    "fe80::1%a-b",
  ])("rejects %j", (value) => {
    expect(() => loadConfig({ TRUSTED_PROXY: value })).toThrow(
      /^TRUSTED_PROXY must be /,
    );
  });
});
