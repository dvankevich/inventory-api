import request from "supertest";
import { describe, expect, it } from "vitest";
import { createTestApp, signIn } from "./helpers.js";

describe("unknown routes", () => {
  it("return 401 without authentication", async () => {
    const app = await createTestApp();

    const res = await request(app).get("/no-such-route");

    expect(res.status).toBe(401);
  });

  it("return 404 with a JSON error body to a signed-in employee", async () => {
    const app = await createTestApp();
    const token = await signIn(app);

    const res = await request(app)
      .get("/no-such-route")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: {
        code: "not_found",
        message: "Route GET /no-such-route not found",
      },
    });
  });
});
