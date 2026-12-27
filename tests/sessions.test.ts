import type { Express } from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createTestApp,
  publicOrigin,
  signIn,
  signInWithCookie,
} from "./helpers.js";

/** Uses the session and returns the response status. */
async function useSession(app: Express, token: string) {
  const res = await request(app)
    .get("/me")
    .set("Authorization", `Bearer ${token}`);
  return res.status;
}

/** Uses the session held in a cookie and returns the response status. */
async function useCookieSession(app: Express, cookie: string) {
  const res = await request(app).get("/me").set("Cookie", cookie);
  return res.status;
}

describe("POST /logout", () => {
  it("ends the current session", async () => {
    const app = await createTestApp();
    const token = await signIn(app);

    const res = await request(app)
      .post("/logout")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(204);
    expect(await useSession(app, token)).toBe(401);
  });

  it("keeps the employee's other sessions", async () => {
    const app = await createTestApp();
    const [current, other] = [await signIn(app), await signIn(app)];

    await request(app)
      .post("/logout")
      .set("Authorization", `Bearer ${current}`);

    expect(await useSession(app, current)).toBe(401);
    expect(await useSession(app, other)).toBe(200);
  });
});

describe("POST /logout with a cookie", () => {
  it("ends the session and clears the cookie", async () => {
    const app = await createTestApp();
    const cookie = await signInWithCookie(app);

    const res = await request(app)
      .post("/logout")
      .set("Origin", publicOrigin)
      .set("Cookie", cookie);

    expect(res.status).toBe(204);
    const cookies = res.get("Set-Cookie")!;
    expect(cookies).toHaveLength(1);
    // Browsers ignore the header unless it has the attributes that the
    // `__Host-` prefix requires.
    expect(cookies[0]!.split("; ").sort()).toEqual([
      "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
      "HttpOnly",
      "Path=/",
      "SameSite=Lax",
      "Secure",
      "__Host-session=",
    ]);
    expect(await useCookieSession(app, cookie)).toBe(401);
  });

  it("does nothing when another site sent the request", async () => {
    const app = await createTestApp();
    const cookie = await signInWithCookie(app);

    const res = await request(app)
      .post("/logout")
      .set("Origin", "https://evil.example")
      .set("Cookie", cookie);

    expect(res.status).toBe(403);
    expect(await useCookieSession(app, cookie)).toBe(200);
  });

  it("leaves the cookie and its session alone when a bearer token decides", async () => {
    const app = await createTestApp();
    const cookie = await signInWithCookie(app);
    const token = await signIn(app);

    const res = await request(app)
      .post("/logout")
      .set("Authorization", `Bearer ${token}`)
      .set("Cookie", cookie);

    expect(res.status).toBe(204);
    expect(res.headers).not.toHaveProperty("set-cookie");
    expect(await useSession(app, token)).toBe(401);
    expect(await useCookieSession(app, cookie)).toBe(200);
  });
});

describe("session expiry", () => {
  const start = new Date("2026-01-01T00:00:00.000Z");
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;

  /** Sets the clock to the given time since the start of the test. */
  function setElapsed(ms: number) {
    vi.setSystemTime(start.getTime() + ms);
  }

  beforeEach(() => {
    // Only the date is faked: the HTTP requests need real timers.
    vi.useFakeTimers({ toFake: ["Date"], now: start });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("ends a session unused for 12 hours", async () => {
    const app = await createTestApp();
    const [used, unused] = [await signIn(app), await signIn(app)];

    setElapsed(12 * hour - 1);
    expect(await useSession(app, used)).toBe(200);
    setElapsed(12 * hour);
    expect(await useSession(app, unused)).toBe(401);
  });

  it("ends a session held in a cookie by the same rules", async () => {
    const app = await createTestApp();
    const [used, unused] = [
      await signInWithCookie(app),
      await signInWithCookie(app),
    ];

    setElapsed(12 * hour - 1);
    expect(await useCookieSession(app, used)).toBe(200);
    setElapsed(12 * hour);
    expect(await useCookieSession(app, unused)).toBe(401);

    for (let elapsed = 20 * hour; elapsed < 30 * day; elapsed += 8 * hour) {
      setElapsed(elapsed);
      expect(await useCookieSession(app, used)).toBe(200);
    }
    setElapsed(30 * day);
    expect(await useCookieSession(app, used)).toBe(401);
  });

  it("keeps a session in regular use past 12 hours", async () => {
    const app = await createTestApp();
    const token = await signIn(app);

    for (const elapsed of [8 * hour, 16 * hour, 24 * hour]) {
      setElapsed(elapsed);
      expect(await useSession(app, token)).toBe(200);
    }
  });

  it("ends a session in regular use 30 days after it was created", async () => {
    const app = await createTestApp();
    const token = await signIn(app);

    for (let elapsed = 8 * hour; elapsed < 30 * day; elapsed += 8 * hour) {
      setElapsed(elapsed);
      expect(await useSession(app, token)).toBe(200);
    }
    setElapsed(30 * day - 1);
    expect(await useSession(app, token)).toBe(200);
    setElapsed(30 * day);
    expect(await useSession(app, token)).toBe(401);
  });

  it("records use only once 5 minutes have passed since the last record", async () => {
    const app = await createTestApp();
    const [early, late] = [await signIn(app), await signIn(app)];

    setElapsed(5 * minute - 1);
    expect(await useSession(app, early)).toBe(200);
    setElapsed(5 * minute);
    expect(await useSession(app, late)).toBe(200);

    // Only a recorded use postpones expiry.
    setElapsed(12 * hour);
    expect(await useSession(app, early)).toBe(401);
    expect(await useSession(app, late)).toBe(200);
  });

  it("measures the 5 minutes from the last record, not from sign-in", async () => {
    const app = await createTestApp();
    const token = await signIn(app);

    setElapsed(5 * minute);
    expect(await useSession(app, token)).toBe(200);
    setElapsed(10 * minute - 1);
    expect(await useSession(app, token)).toBe(200);

    setElapsed(12 * hour + 5 * minute);
    expect(await useSession(app, token)).toBe(401);
  });

  it("deletes sessions unused for 12 hours during login", async () => {
    const app = await createTestApp();
    const expired = await signIn(app);
    setElapsed(1 * hour);
    const valid = await signIn(app);

    setElapsed(12 * hour);
    await signIn(app);

    // With the clock turned back, a session that still existed would be valid.
    setElapsed(1 * hour);
    expect(await useSession(app, expired)).toBe(401);
    expect(await useSession(app, valid)).toBe(200);
  });

  it("deletes sessions created 30 days ago during login", async () => {
    const app = await createTestApp();
    const token = await signIn(app);
    for (let elapsed = 8 * hour; elapsed < 30 * day; elapsed += 8 * hour) {
      setElapsed(elapsed);
      expect(await useSession(app, token)).toBe(200);
    }

    setElapsed(30 * day);
    await signIn(app);

    setElapsed(30 * day - 1);
    expect(await useSession(app, token)).toBe(401);
  });
});
