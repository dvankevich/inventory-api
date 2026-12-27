import type { Express } from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  administrator,
  createAppWithStorekeeper,
  signIn,
  storekeeper,
} from "./helpers.js";

const minute = 60_000;
const start = new Date("2026-01-01T00:00:00.000Z");

beforeEach(() => {
  // Only the date is faked: the HTTP requests need real timers.
  vi.useFakeTimers({ toFake: ["Date"], now: start });
});

afterEach(() => {
  vi.useRealTimers();
});

/** Changes the sender's password to the same one, if it is right. */
function changePassword(app: Express, token: string, currentPassword: string) {
  return request(app)
    .post("/me/password")
    .set("Authorization", `Bearer ${token}`)
    .send({ currentPassword, newPassword: currentPassword });
}

/** Gives a wrong current password the given number of times. */
async function fail(app: Express, token: string, times: number) {
  for (let i = 0; i < times; i++) {
    const res = await changePassword(app, token, "wrong horse battery");
    expect(res.status).toBe(403);
  }
}

describe("wrong current passwords from one employee", () => {
  it("are refused after 10 in any session, even with the right password", async () => {
    const { app } = await createAppWithStorekeeper();
    const token = await signIn(app, storekeeper);
    const other = await signIn(app, storekeeper);
    await fail(app, token, 5);
    await fail(app, other, 5);
    vi.setSystemTime(start.getTime() + 5 * minute);

    const res = await changePassword(app, token, storekeeper.password);

    expect(res.status).toBe(429);
    expect(res.body).toEqual({
      error: {
        code: "too_many_attempts",
        message: "Too many wrong passwords, try again later",
      },
    });
    expect(res.get("Retry-After")).toBe("600");
  });

  it("are allowed again once Retry-After has passed", async () => {
    const { app } = await createAppWithStorekeeper();
    const token = await signIn(app, storekeeper);
    await fail(app, token, 10);

    vi.setSystemTime(start.getTime() + 15 * minute - 1);
    const early = await changePassword(app, token, storekeeper.password);
    expect(early.status).toBe(429);
    vi.setSystemTime(start.getTime() + 15 * minute);
    const later = await changePassword(app, token, storekeeper.password);
    expect(later.status).toBe(204);
  });

  it("do not include successful changes and invalid requests", async () => {
    const { app } = await createAppWithStorekeeper();
    const token = await signIn(app, storekeeper);
    await fail(app, token, 9);
    for (const [password, status] of [
      [storekeeper.password, 204],
      ["too short", 400],
      [storekeeper.password, 204],
    ] as const) {
      const res = await changePassword(app, token, password);
      expect(res.status).toBe(status);
    }

    await fail(app, token, 1);
    const res = await changePassword(app, token, storekeeper.password);
    expect(res.status).toBe(429);
  });

  it("do not affect login or another employee", async () => {
    const { app, token: annaToken } = await createAppWithStorekeeper();
    await fail(app, await signIn(app, storekeeper), 10);

    expect(await signIn(app, storekeeper)).toBeTypeOf("string");
    const res = await changePassword(app, annaToken, administrator.password);
    expect(res.status).toBe(204);
  });
});
