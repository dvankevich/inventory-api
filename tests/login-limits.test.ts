import type { Express } from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { administrator, createTestApp } from "./helpers.js";

const { username, password } = administrator;
const minute = 60_000;
const start = new Date("2026-01-01T00:00:00.000Z");

beforeEach(() => {
  // Only the date is faked: the HTTP requests need real timers.
  vi.useFakeTimers({ toFake: ["Date"], now: start });
});

afterEach(() => {
  vi.useRealTimers();
});

/** Tries to sign in through a proxy that reports the given client address. */
function login(
  app: Express,
  credentials: { username?: string; password?: string } = {},
  address = "203.0.113.1",
) {
  return request(app)
    .post("/login")
    .set("X-Forwarded-For", address)
    .send({ username, password, mode: "bearer", ...credentials });
}

/** Fails to sign in the given number of times. */
async function fail(app: Express, times: number, name = username) {
  for (let i = 0; i < times; i++) {
    const res = await login(app, { username: name, password: "wrong" });
    expect(res.status).toBe(401);
  }
}

describe("failed logins for one username from one address", () => {
  it("are refused after 10, even with the right password", async () => {
    const app = await createTestApp();
    await fail(app, 10);
    vi.setSystemTime(start.getTime() + 5 * minute);

    const res = await login(app);

    expect(res.status).toBe(429);
    expect(res.body).toEqual({
      error: {
        code: "too_many_attempts",
        message: "Too many failed login attempts, try again later",
      },
    });
    expect(res.get("Retry-After")).toBe("600");
  });

  it("are allowed again once Retry-After has passed", async () => {
    const app = await createTestApp();
    await fail(app, 10);

    vi.setSystemTime(start.getTime() + 15 * minute - 1);
    expect((await login(app)).status).toBe(429);
    vi.setSystemTime(start.getTime() + 15 * minute);
    expect((await login(app)).status).toBe(200);
  });

  it("are counted together whatever the letter case", async () => {
    const app = await createTestApp();
    await fail(app, 5, "anna.admin");
    await fail(app, 5, "ANNA.ADMIN");

    expect((await login(app, { username: "Anna.Admin" })).status).toBe(429);
  });

  it("do not include successful logins", async () => {
    const app = await createTestApp();
    await fail(app, 9);
    for (let i = 0; i < 11; i++) {
      expect((await login(app)).status).toBe(200);
    }

    await fail(app, 1);
    expect((await login(app)).status).toBe(429);
  });

  it("do not affect another username or another address", async () => {
    const app = await createTestApp();
    await fail(app, 10);

    await fail(app, 1, "boris");
    expect((await login(app, {}, "203.0.113.2")).status).toBe(200);
  });
});

describe("failed logins from one address", () => {
  it("are refused after 100, whatever the username", async () => {
    const app = await createTestApp();
    const names = Array.from({ length: 100 }, (_, i) => `employee-${i}`);
    const failures = await Promise.all(
      names.map((name) => login(app, { username: name })),
    );
    expect(failures.map((res) => res.status)).toEqual(Array(100).fill(401));
    vi.setSystemTime(start.getTime() + 5 * minute);

    const res = await login(app);

    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe("too_many_attempts");
    expect(res.get("Retry-After")).toBe("600");
    expect((await login(app, {}, "203.0.113.2")).status).toBe(200);
  }, 30_000);

  // Otherwise one device that keeps retrying would lock out its colleagues.
  it("do not include attempts that were already refused", async () => {
    const app = await createTestApp();
    await fail(app, 10);
    for (let i = 0; i < 100; i++) {
      expect((await login(app)).status).toBe(429);
    }

    await fail(app, 1, "boris");
  });
});

describe("the client address", () => {
  /** Whether a new `X-Forwarded-For` value gets around a reached limit. */
  async function isTakenFromHeader(trustedProxy?: string[]) {
    const app = await createTestApp(trustedProxy && { trustedProxy });
    await fail(app, 10);
    const res = await login(app, {}, "203.0.113.2");
    return res.status === 200;
  }

  it("is taken from the header of a trusted proxy", async () => {
    expect(await isTakenFromHeader(["127.0.0.1"])).toBe(true);
  });

  it("is not taken from the header of anyone else", async () => {
    expect(await isTakenFromHeader(["10.0.0.1"])).toBe(false);
  });

  it("is the one that the proxy added, not one sent by the client", async () => {
    const app = await createTestApp();
    await fail(app, 10);

    const res = await login(app, {}, "198.51.100.7, 203.0.113.1");

    expect(res.status).toBe(429);
  });

  it("is the /56 network for IPv6", async () => {
    const app = await createTestApp();
    for (let i = 0; i < 10; i++) {
      await login(app, { password: "wrong" }, `2001:db8:0:${i}::1`);
    }

    expect((await login(app, {}, "2001:db8:0:ff::1")).status).toBe(429);
    expect((await login(app, {}, "2001:db8:0:100::1")).status).toBe(200);
  });
});
