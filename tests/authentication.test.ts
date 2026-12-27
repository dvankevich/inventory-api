import type { Express } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  createTestApp,
  openTestDb,
  publicOrigin,
  signIn,
  signInWithCookie,
} from "./helpers.js";

const unauthenticated = {
  error: { code: "unauthenticated", message: "Authentication required" },
};

describe("requests without a valid token", () => {
  it.each([
    ["get", "/me"],
    ["get", "/no-such-route"],
    ["post", "/no-such-route"],
    ["post", "/health"],
    ["get", "/login"],
    ["options", "/health"],
    ["options", "/login"],
  ] as const)("get 401 from %s %s", async (method, path) => {
    const app = createApp(openTestDb(), { publicOrigin });

    const res = await request(app)[method](path);

    expect(res.status).toBe(401);
    expect(res.body).toEqual(unauthenticated);
  });

  it.each([
    ["an unknown token", `Bearer ${"A".repeat(43)}`],
    ["an empty token", "Bearer "],
    ["another scheme", "Basic YWRtaW46cGFzc3dvcmQ="],
  ])("get 401 with %s", async (_name, authorization) => {
    const app = createApp(openTestDb(), { publicOrigin });

    const res = await request(app)
      .get("/me")
      .set("Authorization", authorization);

    expect(res.status).toBe(401);
    expect(res.body).toEqual(unauthenticated);
  });
});

describe("requests with a session cookie", () => {
  it("are authenticated, whatever other cookies are sent", async () => {
    const app = await createTestApp();
    const cookie = await signInWithCookie(app);

    const res = await request(app)
      .get("/me")
      .set("Cookie", `theme=dark; ${cookie}; x__Host-session=other`);

    expect(res.status).toBe(200);
    expect(res.body.username).toBe("anna.admin");
  });

  // Browsers do not protect a cookie with such a name the way they protect
  // `__Host-` cookies, so a sibling subdomain could set it.
  it("are not confused by a name that only looks like ours", async () => {
    const app = await createTestApp();
    const cookie = await signInWithCookie(app);

    const res = await request(app)
      .get("/me")
      .set("Cookie", `\u00a0__Host-session=other; ${cookie}`);

    expect(res.status).toBe(200);
  });

  it.each([
    ["an unknown token", `__Host-session=${"A".repeat(43)}`],
    ["an empty token", "__Host-session="],
    ["only other cookies", "theme=dark; session"],
  ])("get 401 with %s", async (_name, cookie) => {
    const app = await createTestApp();

    const res = await request(app).get("/me").set("Cookie", cookie);

    expect(res.status).toBe(401);
    expect(res.body).toEqual(unauthenticated);
  });

  it.each([
    ["an unknown token", `Bearer ${"A".repeat(43)}`],
    ["another scheme", "Basic YWRtaW46cGFzc3dvcmQ="],
    ["an empty value", ""],
  ])(
    "get 401 if the Authorization header has %s",
    async (_name, authorization) => {
      const app = await createTestApp();
      const cookie = await signInWithCookie(app);

      const res = await request(app)
        .get("/me")
        .set("Cookie", cookie)
        .set("Authorization", authorization);

      expect(res.status).toBe(401);
    },
  );
});

describe("origin check", () => {
  const origins = [
    ["another origin", { Origin: "https://evil.example" }],
    ["no origin", {}],
  ] as const;
  const changing = ["post", "put", "patch", "delete"] as const;
  const reading = ["get", "head", "options"] as const;

  function send(
    app: Express,
    method: (typeof changing | typeof reading)[number],
  ) {
    return request(app)[method]("/no-such-route");
  }

  for (const [name, headers] of origins) {
    it.each(changing)(`refuses %s by cookie with ${name}`, async (method) => {
      const app = await createTestApp();
      const cookie = await signInWithCookie(app);

      const res = await send(app, method).set("Cookie", cookie).set(headers);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("invalid_origin");
    });

    // 404 means that the request got past authentication and the origin check.
    it.each(reading)(`allows %s by cookie with ${name}`, async (method) => {
      const app = await createTestApp();
      const cookie = await signInWithCookie(app);

      const res = await send(app, method).set("Cookie", cookie).set(headers);

      expect(res.status).toBe(404);
    });

    it.each(changing)(`allows %s by bearer with ${name}`, async (method) => {
      const app = await createTestApp();
      const token = await signIn(app);
      const cookie = await signInWithCookie(app);

      const res = await send(app, method)
        .set("Authorization", `Bearer ${token}`)
        .set("Cookie", cookie)
        .set(headers);

      expect(res.status).toBe(404);
    });
  }

  it.each(changing)("allows %s by cookie from our origin", async (method) => {
    const app = await createTestApp();
    const cookie = await signInWithCookie(app);

    const res = await send(app, method)
      .set("Cookie", cookie)
      .set("Origin", publicOrigin);

    expect(res.status).toBe(404);
  });
});
