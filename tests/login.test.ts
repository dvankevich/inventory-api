import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import {
  administrator,
  createTestApp,
  publicOrigin,
  signIn,
} from "./helpers.js";

const { username, password } = administrator;

describe("POST /login in bearer mode", () => {
  it("returns a token in the body and sets no cookie", async () => {
    const app = await createTestApp();

    const res = await request(app)
      .post("/login")
      .send({ username, password, mode: "bearer" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
    });
    expect(res.headers).not.toHaveProperty("set-cookie");
  });

  it.each(["anna.admin", "ANNA.ADMIN"])(
    "accepts the username in any case: %s",
    async (username) => {
      const app = await createTestApp();

      const res = await request(app)
        .post("/login")
        .send({ username, password, mode: "bearer" });

      expect(res.status).toBe(200);
    },
  );

  it.each([
    ["an unknown username", { username: "nobody", password }],
    ["a wrong password", { username, password: "wrong horse battery" }],
    [
      "a password in another case",
      { username, password: password.toUpperCase() },
    ],
  ])("gives the same 401 for %s", async (_name, credentials) => {
    const app = await createTestApp();

    const res = await request(app)
      .post("/login")
      .send({ ...credentials, mode: "bearer" });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      error: {
        code: "invalid_credentials",
        message: "Invalid username or password",
      },
    });
  });
});

describe("POST /login in bearer mode from another origin", () => {
  it("is not refused", async () => {
    const app = await createTestApp();

    const res = await request(app)
      .post("/login")
      .set("Origin", "https://evil.example")
      .send({ username, password, mode: "bearer" });

    expect(res.status).toBe(200);
  });
});

describe("POST /login in cookie mode", () => {
  it.each([
    ["by default", { username, password }],
    ["when asked for", { username, password, mode: "cookie" }],
  ])("puts the token only in a protected cookie %s", async (_name, body) => {
    const app = await createTestApp();

    const res = await request(app)
      .post("/login")
      .set("Origin", publicOrigin)
      .send(body);

    expect(res.status).toBe(204);
    expect(res.text).toBe("");
    const cookies = res.get("Set-Cookie")!;
    expect(cookies).toHaveLength(1);
    const [pair, ...attributes] = cookies[0]!.split("; ");
    expect(pair).toMatch(/^__Host-session=[A-Za-z0-9_-]{43}$/);
    expect(attributes.sort()).toEqual([
      "HttpOnly",
      "Path=/",
      "SameSite=Lax",
      "Secure",
    ]);
  });

  it("gives 401 and no cookie for a wrong password", async () => {
    const app = await createTestApp();

    const res = await request(app)
      .post("/login")
      .set("Origin", publicOrigin)
      .send({ username, password: "wrong horse battery" });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("invalid_credentials");
    expect(res.headers).not.toHaveProperty("set-cookie");
  });

  it.each([
    ["another origin", "https://evil.example"],
    ["another scheme", "http://inventory.example"],
    ["an opaque origin", "null"],
    ["no origin", undefined],
  ])("gives 403 and no cookie with %s", async (_name, origin) => {
    const app = await createTestApp();
    const req = request(app).post("/login");
    if (origin !== undefined) {
      req.set("Origin", origin);
    }

    const res = await req.send({ username, password });

    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      error: { code: "invalid_origin", message: "Origin not allowed" },
    });
    expect(res.headers).not.toHaveProperty("set-cookie");
  });
});

describe("POST /login with invalid input", () => {
  it.each([
    ["an unknown mode", { username, password, mode: "other" }],
    ["no username", { password, mode: "bearer" }],
    ["no password", { username, mode: "bearer" }],
    ["a non-string password", { username, password: 1, mode: "bearer" }],
    ["an array body", []],
  ])("gives 400 for %s", async (_name, body) => {
    const app = await createTestApp();

    const res = await request(app).post("/login").send(body);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
  });

  it("gives 400 without a body", async () => {
    const app = await createTestApp();

    const res = await request(app).post("/login");

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
  });

  it("gives 400 for malformed JSON without repeating or logging it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const app = await createTestApp();

    const res = await request(app)
      .post("/login")
      .set("Content-Type", "application/json")
      .send(`{"password": ${password}`);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: { code: "invalid_input", message: "Malformed request" },
    });
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });
});

describe("GET /me", () => {
  it("returns the signed-in employee without the password hash", async () => {
    const app = await createTestApp();
    const token = await signIn(app);

    const res = await request(app)
      .get("/me")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: 1,
      username: "anna.admin",
      displayName: "Anna Admin",
      role: "administrator",
      active: true,
      createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
    });
  });

  it("works for several sessions at once", async () => {
    const app = await createTestApp();
    const tokens = [await signIn(app), await signIn(app)];

    for (const token of tokens) {
      const res = await request(app)
        .get("/me")
        .set("Authorization", `Bearer ${token}`);
      expect(res.status).toBe(200);
    }
  });
});
