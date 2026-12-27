import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { administrator, createTestApp, signIn } from "./helpers.js";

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

describe("POST /login with invalid input", () => {
  it.each([
    ["no mode", { username, password }],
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
