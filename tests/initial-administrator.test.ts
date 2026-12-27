import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import type { Db } from "../src/db/client.js";
import { createInitialAdministrator } from "../src/initial-administrator.js";
import { administrator, openTestDb, publicOrigin, signIn } from "./helpers.js";

const env = {
  ADMIN_USERNAME: administrator.username,
  ADMIN_PASSWORD: administrator.password,
  ADMIN_DISPLAY_NAME: administrator.displayName,
};

/** Runs the initialisation step the way the server does at startup. */
function start(db: Db, env: NodeJS.ProcessEnv) {
  return createInitialAdministrator(db, loadConfig(env).initialAdministrator);
}

async function statusOfMe(db: Db, credentials: typeof administrator) {
  const app = createApp(db, { publicOrigin });
  const token = await signIn(app, credentials);
  const res = await request(app)
    .get("/me")
    .set("Authorization", `Bearer ${token}`);
  return res.status;
}

describe("initial administrator", () => {
  it("can sign in after the first start", async () => {
    const db = openTestDb();

    await start(db, env);

    expect(await statusOfMe(db, administrator)).toBe(200);
  });

  it("is not changed or replaced by later starts", async () => {
    const db = openTestDb();
    await start(db, env);

    await start(db, {});
    await start(db, { ...env, ADMIN_PASSWORD: "another long password" });
    await start(db, { ...env, ADMIN_USERNAME: "boris" });

    expect(await statusOfMe(db, administrator)).toBe(200);
    expect(
      await statusOfMe(db, {
        ...administrator,
        password: "another long password",
      }),
    ).toBe(401);
    expect(await statusOfMe(db, { ...administrator, username: "boris" })).toBe(
      401,
    );
  });

  it("is required: every missing variable is named", async () => {
    await expect(start(openTestDb(), {})).rejects.toThrow(
      /ADMIN_USERNAME[^]*ADMIN_PASSWORD[^]*ADMIN_DISPLAY_NAME/,
    );
  });

  it.each([
    ["ADMIN_USERNAME", "z9"],
    ["ADMIN_USERNAME", "a".repeat(33)],
    ["ADMIN_USERNAME", "anna admin"],
    ["ADMIN_USERNAME", "анна"],
    ["ADMIN_USERNAME", ""],
    ["ADMIN_PASSWORD", "elevenchars"],
    ["ADMIN_PASSWORD", "x".repeat(129)],
    ["ADMIN_PASSWORD", ""],
    ["ADMIN_DISPLAY_NAME", "   "],
  ])("rejects %s=%j, naming only that variable", async (name, value) => {
    const error: Error = await start(openTestDb(), {
      ...env,
      [name]: value,
    }).then(
      () => expect.fail("the start should have failed"),
      (err) => err,
    );

    expect(error.message.match(/ADMIN_[A-Z_]+/g)).toEqual([name]);
    if (value.trim()) {
      expect(error.message).not.toContain(value);
    }
  });

  it.each([
    ["ADMIN_USERNAME", "username", "abc"],
    ["ADMIN_USERNAME", "username", "a.b_c-9".padEnd(32, "z")],
    ["ADMIN_PASSWORD", "password", "twelve chars"],
    ["ADMIN_PASSWORD", "password", "x".repeat(128)],
  ])("accepts %s at the limits of its rule", async (name, field, value) => {
    const db = openTestDb();

    await start(db, { ...env, [name]: value });

    expect(await statusOfMe(db, { ...administrator, [field]: value })).toBe(
      200,
    );
  });
});
