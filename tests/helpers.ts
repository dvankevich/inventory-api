import { once } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";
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

/** Sends a request to add a product. */
export function postProduct(app: Express, token: string, body: object) {
  return request(app)
    .post("/products")
    .set("Authorization", `Bearer ${token}`)
    .send(body);
}

/** Sends a request to change a product. */
export function patchProduct(
  app: Express,
  token: string,
  id: number | string,
  body: object,
) {
  return request(app)
    .patch(`/products/${id}`)
    .set("Authorization", `Bearer ${token}`)
    .send(body);
}

/** Sends a request to list the products. */
export function getProducts(
  app: Express,
  token: string,
  query: Record<string, unknown> = {},
) {
  return request(app)
    .get("/products")
    .query(query)
    .set("Authorization", `Bearer ${token}`);
}

/** Sends a request to open a product. */
export function getProduct(app: Express, token: string, id: number | string) {
  return request(app)
    .get(`/products/${id}`)
    .set("Authorization", `Bearer ${token}`);
}

/** Sends a request to record a movement of a product. */
export function postMovement(
  app: Express,
  token: string,
  productId: number | string,
  body: object,
) {
  return request(app)
    .post(`/products/${productId}/movements`)
    .set("Authorization", `Bearer ${token}`)
    .send(body);
}

/** Sends a request to list a product's movements. */
export function getMovements(
  app: Express,
  token: string,
  productId: number | string,
  query: Record<string, unknown> = {},
) {
  return request(app)
    .get(`/products/${productId}/movements`)
    .query(query)
    .set("Authorization", `Bearer ${token}`);
}

/** Uses the session and returns the response status. */
export async function useSession(app: Express, token: string) {
  const res = await request(app)
    .get("/me")
    .set("Authorization", `Bearer ${token}`);
  return res.status;
}

/**
 * Creates the app with an administrator, who is signed in and has id 1, and a
 * storekeeper, who has id 2.
 */
export async function createAppWithStorekeeper() {
  const app = await createTestApp();
  const token = await signIn(app);
  await postEmployee(app, token, storekeeper);
  return { app, token };
}

/**
 * Sends a request whose body arrives only after `meanwhile` has finished, and
 * returns the response status.
 */
export async function sendSlowly(
  app: Express,
  token: string,
  { method, path, body }: { method: string; path: string; body: object },
  meanwhile: () => Promise<unknown>,
) {
  const server = http.createServer(app).listen(0);
  try {
    await once(server, "listening");
    const req = http.request({
      port: (server.address() as AddressInfo).port,
      method,
      path,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Expect: "100-continue",
      },
    });
    const response = once(req, "response");
    req.flushHeaders();
    // The server answers this and then handles the request up to the point
    // where it needs the body.
    await once(req, "continue");
    await meanwhile();
    req.end(JSON.stringify(body));
    const [res] = (await response) as [http.IncomingMessage];
    res.resume();
    return res.statusCode;
  } finally {
    server.close();
  }
}
