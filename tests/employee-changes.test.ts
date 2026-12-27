import { once } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import {
  createTestApp,
  getEmployees,
  patchEmployee,
  administrator,
  postEmployee,
  signIn,
  storekeeper,
  useSession,
} from "./helpers.js";

/**
 * Creates the app with an administrator, who is signed in and has id 1, and a
 * storekeeper, who has id 2.
 */
async function createAppWithStorekeeper() {
  const app = await createTestApp();
  const token = await signIn(app);
  await postEmployee(app, token, storekeeper);
  return { app, token };
}

describe("PATCH /employees/:id", () => {
  it.each([
    { displayName: "Boris Renamed" },
    { role: "administrator" },
    { active: false },
    { displayName: "Boris Renamed", role: "administrator", active: false },
  ])("changes only the given fields: %j", async (changes) => {
    const { app, token } = await createAppWithStorekeeper();
    const [anna, before] = (await getEmployees(app, token)).body;

    const res = await patchEmployee(app, token, 2, changes);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ...before, ...changes });
    expect((await getEmployees(app, token)).body).toEqual([anna, res.body]);
  });

  it("removes spaces around the display name", async () => {
    const { app, token } = await createAppWithStorekeeper();

    const res = await patchEmployee(app, token, 2, { displayName: " Bo " });

    expect(res.body.displayName).toBe("Bo");
  });

  it.each([
    ["no fields", {}],
    ["a list", []],
    ["a blank display name", { displayName: " " }],
    ["a display name of null", { displayName: null }],
    ["an unknown role", { role: "owner" }],
    ["a status that is not a boolean", { active: "false" }],
    ["a username", { username: "clara" }],
    ["a password", { password: "yet another password" }],
    ["one invalid field of two", { displayName: "Bo", active: 0 }],
    ["a field that cannot be changed", { displayName: "Bo", id: 3 }],
  ])("gives 400 for %s and changes nothing", async (_name, body) => {
    const { app, token } = await createAppWithStorekeeper();

    const res = await patchEmployee(app, token, 2, body);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
    const list = await getEmployees(app, token);
    expect(list.body[1]).toMatchObject({
      id: 2,
      username: "boris.store",
      displayName: "Boris Store",
      role: "storekeeper",
      active: true,
    });
  });

  it("gives 400 without a body", async () => {
    const { app, token } = await createAppWithStorekeeper();

    const res = await request(app)
      .patch("/employees/2")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
  });

  it.each(["3", "0", "-2", "2.5", "0x2", "boris.store", "9".repeat(30)])(
    "gives 404 for an unknown employee: %s",
    async (id) => {
      const { app, token } = await createAppWithStorekeeper();

      const res = await patchEmployee(app, token, id, { active: false });

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("employee_not_found");
    },
  );

  it("gives 403 to a storekeeper", async () => {
    const { app } = await createAppWithStorekeeper();
    const token = await signIn(app, storekeeper);

    const res = await patchEmployee(app, token, 2, { role: "administrator" });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("forbidden");
  });

  it("gives 401 without authentication", async () => {
    const { app } = await createAppWithStorekeeper();

    const res = await request(app).patch("/employees/2").send({ role: "x" });

    expect(res.status).toBe(401);
  });
});

describe("a role change", () => {
  it("applies from the next request, in the same session", async () => {
    const { app, token } = await createAppWithStorekeeper();
    const borisToken = await signIn(app, storekeeper);
    const listAsBoris = async () => {
      const res = await getEmployees(app, borisToken);
      return res.status;
    };
    expect(await listAsBoris()).toBe(403);

    await patchEmployee(app, token, 2, { role: "administrator" });
    expect(await listAsBoris()).toBe(200);

    await patchEmployee(app, token, 2, { role: "storekeeper" });
    expect(await listAsBoris()).toBe(403);
    expect(await useSession(app, borisToken)).toBe(200);
  });
});

describe("deactivation", () => {
  it("ends all sessions of that employee, and reactivation restores none", async () => {
    const { app, token } = await createAppWithStorekeeper();
    const earlier = [
      await signIn(app, storekeeper),
      await signIn(app, storekeeper),
    ];

    await patchEmployee(app, token, 2, { active: false });
    for (const token of earlier) {
      expect(await useSession(app, token)).toBe(401);
    }
    expect(await useSession(app, token)).toBe(200);

    await patchEmployee(app, token, 2, { active: true });
    for (const token of earlier) {
      expect(await useSession(app, token)).toBe(401);
    }
    const later = await signIn(app, storekeeper);
    expect(await useSession(app, later)).toBe(200);
  });

  it("makes login fail the way a wrong password does", async () => {
    const { app, token } = await createAppWithStorekeeper();
    const login = (password: string) =>
      request(app)
        .post("/login")
        .send({ username: storekeeper.username, password, mode: "bearer" });
    const wrongPassword = await login("wrong horse battery");

    await patchEmployee(app, token, 2, { active: false });
    const deactivated = await login(storekeeper.password);

    expect(deactivated.status).toBe(401);
    expect(deactivated.body).toEqual(wrongPassword.body);
  });

  // Checking a password takes a while. More logins than can be checked at once
  // make sure that some of them are still waiting when the employee is
  // deactivated.
  it("leaves no session from a login that was in progress", async () => {
    const { app, token } = await createAppWithStorekeeper();
    const logins = Array.from({ length: 9 }, () => signIn(app, storekeeper));

    const res = await patchEmployee(app, token, 2, { active: false });
    const tokens = (await Promise.all(logins)).filter(Boolean);
    await patchEmployee(app, token, 2, { active: true });

    expect(res.status).toBe(200);
    // Otherwise no login was in progress, and the test proves nothing.
    expect(tokens.length).toBeLessThan(logins.length);
    for (const token of tokens) {
      expect(await useSession(app, token)).toBe(401);
    }
  });
});

describe("the last active administrator", () => {
  it.each([
    { active: false },
    { role: "storekeeper" },
    { displayName: "Anna Renamed", role: "storekeeper" },
  ])("is kept: %j gives 409 and changes nothing", async (changes) => {
    const { app, token } = await createAppWithStorekeeper();
    // An administrator who is deactivated does not count.
    await patchEmployee(app, token, 2, {
      role: "administrator",
      active: false,
    });

    const res = await patchEmployee(app, token, 1, changes);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("last_administrator");
    const me = await request(app)
      .get("/me")
      .set("Authorization", `Bearer ${token}`);
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({
      displayName: administrator.displayName,
      role: "administrator",
      active: true,
    });
  });

  it("can be renamed", async () => {
    const { app, token } = await createAppWithStorekeeper();

    const res = await patchEmployee(app, token, 1, {
      displayName: "Anna Renamed",
      role: "administrator",
      active: true,
    });

    expect(res.status).toBe(200);
  });

  it.each([{ active: false }, { role: "storekeeper" }])(
    "is no longer the last once there is another: %j",
    async (changes) => {
      const { app, token } = await createAppWithStorekeeper();
      await patchEmployee(app, token, 2, { role: "administrator" });

      const res = await patchEmployee(app, token, 1, changes);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject(changes);
    },
  );
});

/**
 * Sends a request whose body arrives only after `meanwhile` has finished, and
 * returns the response status.
 */
async function sendSlowly(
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

describe("an administrator who loses access while sending a request", () => {
  const requests = [
    {
      method: "PATCH",
      path: "/employees/2",
      body: { role: "administrator", active: true },
    },
    {
      method: "POST",
      path: "/employees",
      body: { ...storekeeper, username: "clara" },
    },
  ];
  const losses = [
    { changes: { role: "storekeeper" }, status: 403 },
    { changes: { active: false }, status: 401 },
  ];

  it.each(
    requests.flatMap((sent) => losses.map((loss) => ({ sent, ...loss }))),
  )(
    "is refused: $sent.method after $changes gives $status",
    async ({ sent, changes, status }) => {
      const { app, token } = await createAppWithStorekeeper();
      await patchEmployee(app, token, 2, { role: "administrator" });
      const borisToken = await signIn(app, storekeeper);

      const result = await sendSlowly(app, borisToken, sent, () =>
        patchEmployee(app, token, 2, changes),
      );

      expect(result).toBe(status);
      const { body: employees } = await getEmployees(app, token);
      expect(employees).toHaveLength(2);
      expect(employees[1]).toMatchObject(changes);
    },
  );
});

describe("DELETE /employees/:id", () => {
  it("does not exist", async () => {
    const { app, token } = await createAppWithStorekeeper();

    const res = await request(app)
      .delete("/employees/2")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(404);
    expect(await signIn(app, storekeeper)).toBeTypeOf("string");
  });
});
