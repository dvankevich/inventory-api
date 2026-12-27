import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { closeDb } from "../src/db/client.js";
import { appConfig, openTestDb } from "./helpers.js";

describe("GET /health", () => {
  it("returns 200 when the database is reachable", async () => {
    const app = createApp(openTestDb(), appConfig);

    const res = await request(app).get("/health");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", db: "ok" });
  });

  it("returns 503 when the database is unreachable", async () => {
    const db = openTestDb();
    closeDb(db);
    const app = createApp(db, appConfig);

    const res = await request(app).get("/health");

    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: "error", db: "error" });
  });
});
