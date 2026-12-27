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
