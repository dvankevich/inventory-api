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

/** An employee to add, in the form that `POST /employees` takes. */
export const storekeeper = {
  username: "Boris.Store",
  displayName: "Boris Store",
  role: "storekeeper",
  password: "another long password",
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

/** Sends a request to list the employees. */
export function getEmployees(app: Express, token: string) {
  return request(app).get("/employees").set("Authorization", `Bearer ${token}`);
}

/** Sends a request to add an employee. */
export function postEmployee(app: Express, token: string, body: object) {
  return request(app)
    .post("/employees")
    .set("Authorization", `Bearer ${token}`)
    .send(body);
}

/** Sends a request to change an employee. */
export function patchEmployee(
  app: Express,
  token: string,
  id: number | string,
  body: object,
) {
  return request(app)
    .patch(`/employees/${id}`)
    .set("Authorization", `Bearer ${token}`)
    .send(body);
}

/** Uses the session and returns the response status. */
export async function useSession(app: Express, token: string) {
  const res = await request(app)
    .get("/me")
    .set("Authorization", `Bearer ${token}`);
  return res.status;
}
