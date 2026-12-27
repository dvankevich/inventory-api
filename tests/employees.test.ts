import { eq } from "drizzle-orm";
import type { Express } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { employees } from "../src/db/schema.js";
import { createInitialAdministrator } from "../src/initial-administrator.js";
import {
  administrator,
  appConfig,
  createTestApp,
  openTestDb,
  signIn,
} from "./helpers.js";

const storekeeper = {
  username: "Boris.Store",
  displayName: "Boris Store",
  role: "storekeeper",
  password: "another long password",
};

const createdAt = expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/);

/** Sends a request to add an employee. */
function postEmployee(app: Express, token: string, body: object) {
  return request(app)
    .post("/employees")
    .set("Authorization", `Bearer ${token}`)
    .send(body);
}

describe("POST /employees", () => {
  it.each(["storekeeper", "administrator"])(
    "adds a %s, who can sign in right away",
    async (role) => {
      const app = await createTestApp();
      const token = await signIn(app);

      const res = await postEmployee(app, token, { ...storekeeper, role });

      expect(res.status).toBe(201);
      expect(res.body).toEqual({
        id: 2,
        username: "boris.store",
        displayName: "Boris Store",
        role,
        active: true,
        createdAt,
      });
      const me = await request(app)
        .get("/me")
        .set("Authorization", `Bearer ${await signIn(app, storekeeper)}`);
      expect(me.status).toBe(200);
      expect(me.body).toEqual(res.body);
    },
  );
});

describe("POST /employees with invalid input", () => {
  it.each([
    ["a missing username", { username: undefined }, ["username"]],
    ["a non-string username", { username: 12345 }, ["username"]],
    ["a short username", { username: "bo" }, ["username"]],
    ["a long username", { username: "b".repeat(33) }, ["username"]],
    ["a username with a space", { username: "boris store" }, ["username"]],
    ["a username in Cyrillic", { username: "борис" }, ["username"]],
    ["a missing display name", { displayName: undefined }, ["displayName"]],
    ["a non-string display name", { displayName: {} }, ["displayName"]],
    ["a blank display name", { displayName: "  " }, ["displayName"]],
    ["a missing role", { role: undefined }, ["role"]],
    ["an unknown role", { role: "owner" }, ["role"]],
    ["a role in a list", { role: ["storekeeper"] }, ["role"]],
    ["a missing password", { password: undefined }, ["password"]],
    ["a non-string password", { password: 123456789012 }, ["password"]],
    ["a short password", { password: "elevenchars" }, ["password"]],
    ["a long password", { password: "x".repeat(129) }, ["password"]],
    [
      "several invalid fields",
      { username: "bo", role: "owner", password: "elevenchars" },
      ["username", "role", "password"],
    ],
  ])("gives 400 for %s, naming the fields", async (_name, change, fields) => {
    const app = await createTestApp();
    const token = await signIn(app);

    const res = await postEmployee(app, token, { ...storekeeper, ...change });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
    const message: string = res.body.error.message;
    expect(message.match(/\w+(?= must)/g)).toEqual(fields);
    expect(message).not.toContain("elevenchars");
  });

  it("gives 400 without a body", async () => {
    const app = await createTestApp();
    const token = await signIn(app);

    const res = await request(app)
      .post("/employees")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
  });
});

describe("POST /employees with a taken username", () => {
  it.each(["boris.store", "BORIS.STORE"])(
    "gives 409 for %s",
    async (username) => {
      const app = await createTestApp();
      const token = await signIn(app);
      await postEmployee(app, token, storekeeper);

      const res = await postEmployee(app, token, {
        ...storekeeper,
        username,
        password: "yet another password",
      });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe("username_taken");
      // The employee who has the username is not changed.
      expect(await signIn(app, storekeeper)).toBeTypeOf("string");
    },
  );

  it("gives 409 to all but one of simultaneous requests", async () => {
    const app = await createTestApp();
    const token = await signIn(app);

    const responses = await Promise.all(
      [1, 2, 3].map(() => postEmployee(app, token, storekeeper)),
    );

    expect(responses.map((res) => res.status).sort()).toEqual([201, 409, 409]);
  });
});

describe("GET /employees", () => {
  it("lists all employees, including deactivated ones", async () => {
    const db = openTestDb();
    await createInitialAdministrator(db, administrator);
    const app = createApp(db, appConfig);
    const token = await signIn(app);
    await postEmployee(app, token, storekeeper);
    // There is no endpoint that deactivates an employee yet.
    db.update(employees)
      .set({ active: false })
      .where(eq(employees.username, "boris.store"))
      .run();

    const res = await request(app)
      .get("/employees")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      {
        id: 1,
        username: "anna.admin",
        displayName: "Anna Admin",
        role: "administrator",
        active: true,
        createdAt,
      },
      {
        id: 2,
        username: "boris.store",
        displayName: "Boris Store",
        role: "storekeeper",
        active: false,
        createdAt,
      },
    ]);
  });
});

describe("roles", () => {
  /** Creates the app and signs in as a storekeeper. */
  async function signInAsStorekeeper() {
    const app = await createTestApp();
    await postEmployee(app, await signIn(app), storekeeper);
    return { app, token: await signIn(app, storekeeper) };
  }

  it.each([
    ["get", undefined],
    ["post", { ...storekeeper, username: "clara" }],
    ["post", { username: "invalid input" }],
  ] as const)(
    "refuse a storekeeper: %s /employees with %j",
    async (method, body) => {
      const { app, token } = await signInAsStorekeeper();
      const client = request(app);

      const res = await client[method]("/employees")
        .set("Authorization", `Bearer ${token}`)
        .send(body);

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("forbidden");
    },
  );

  it.each(["get", "post"] as const)(
    "do not matter without authentication: %s /employees gives 401",
    async (method) => {
      const app = await createTestApp();

      const res = await request(app)[method]("/employees");

      expect(res.status).toBe(401);
    },
  );

  it.each([
    ["get", "/me", 200],
    ["get", "/no-such-route", 404],
    ["post", "/logout", 204],
  ] as const)(
    "leave other endpoints open to a storekeeper: %s %s",
    async (method, path, status) => {
      const { app, token } = await signInAsStorekeeper();
      const client = request(app);

      const res = await client[method](path).set(
        "Authorization",
        `Bearer ${token}`,
      );

      expect(res.status).toBe(status);
    },
  );
});
