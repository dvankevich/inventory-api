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

/** Creates the app over a database that has only the initial administrator. */
export async function createTestApp() {
  const db = openTestDb();
  await createInitialAdministrator(db, administrator);
  return createApp(db);
}

/** Signs in and returns the token. */
export async function signIn(app: Express, credentials = administrator) {
  const { username, password } = credentials;
  const res = await request(app)
    .post("/login")
    .send({ username, password, mode: "bearer" });
  return res.body.token as string;
}
