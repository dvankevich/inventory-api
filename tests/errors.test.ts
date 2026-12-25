import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { openTestDb } from "./helpers.js";

describe("unknown routes", () => {
  it("return 404 with a JSON error body", async () => {
    const app = createApp(openTestDb());

    const res = await request(app).get("/no-such-route");

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: {
        code: "not_found",
        message: "Route GET /no-such-route not found",
      },
    });
  });
});
