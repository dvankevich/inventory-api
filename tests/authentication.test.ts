import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { openTestDb } from "./helpers.js";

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
    const app = createApp(openTestDb());

    const res = await request(app)[method](path);

    expect(res.status).toBe(401);
    expect(res.body).toEqual(unauthenticated);
  });

  it.each([
    ["an unknown token", `Bearer ${"A".repeat(43)}`],
    ["an empty token", "Bearer "],
    ["another scheme", "Basic YWRtaW46cGFzc3dvcmQ="],
  ])("get 401 with %s", async (_name, authorization) => {
    const app = createApp(openTestDb());

    const res = await request(app)
      .get("/me")
      .set("Authorization", authorization);

    expect(res.status).toBe(401);
    expect(res.body).toEqual(unauthenticated);
  });
});
