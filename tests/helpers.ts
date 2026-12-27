import type { Express } from "express";
import request from "supertest";
import { createApp } from "../src/app.js";
import { openDb, runMigrations } from "../src/db/client.js";
import { createInitialAdministrator } from "../src/initial-administrator.js";

/** Opens an in-memory database with all migrations applied. */
export function openTestDb() {
  const db = openDb(":memory:");
  runMigrations(db);
  return db;
}

export const administrator = {
  username: "Anna.Admin",
  password: "correct horse battery",
  displayName: "Anna Admin",
};

export const publicOrigin = "https://inventory.example";

/** Settings for tests that do not depend on them. */
export const appConfig = { publicOrigin, trustedProxy: ["loopback"] };

/** Creates the app over a database that has only the initial administrator. */
export async function createTestApp(config: Partial<typeof appConfig> = {}) {
  const db = openTestDb();
  await createInitialAdministrator(db, administrator);
  return createApp(db, { ...appConfig, ...config });
}

/** Signs in and returns the token. */
export async function signIn(app: Express, credentials = administrator) {
  const { username, password } = credentials;
  const res = await request(app)
    .post("/login")
    .send({ username, password, mode: "bearer" });
  return res.body.token as string;
}

/** Signs in the way a browser does and returns the `Cookie` header to send. */
export async function signInWithCookie(app: Express) {
  const { username, password } = administrator;
  const res = await request(app)
    .post("/login")
    .set("Origin", publicOrigin)
    .send({ username, password });
  return res.get("Set-Cookie")![0]!.split(";")[0]!;
}
