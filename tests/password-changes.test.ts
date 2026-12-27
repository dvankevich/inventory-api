import type { Express } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import {
  createAppWithStorekeeper,
  patchEmployee,
  sendSlowly,
  signIn,
  storekeeper,
  useSession,
} from "./helpers.js";

const oldPassword = storekeeper.password;
const newPassword = "a brand new password";

/** Sends a request to change the sender's own password. */
function changePassword(app: Express, token: string, body: object) {
  return request(app)
    .post("/me/password")
    .set("Authorization", `Bearer ${token}`)
    .send(body);
}

/** Sends a request to reset an employee's password. */
function resetPassword(
  app: Express,
  token: string,
  id: number | string,
  body: object,
) {
  return request(app)
    .post(`/employees/${id}/password`)
    .set("Authorization", `Bearer ${token}`)
    .send(body);
}

/** Signs in as the storekeeper and returns the response status. */
async function loginStatus(app: Express, password: string) {
  const res = await request(app)
    .post("/login")
    .send({ username: storekeeper.username, password, mode: "bearer" });
  return res.status;
}

const invalidPasswords = [
  ["a missing password", undefined],
  ["a non-string password", 123456789012],
  ["a short password", "elevenchars"],
  ["a long password", "x".repeat(129)],
] as const;

describe("POST /me/password", () => {
  it("replaces the password and ends all sessions but the current", async () => {
    const { app, token: annaToken } = await createAppWithStorekeeper();
    const current = await signIn(app, storekeeper);
    const other = await signIn(app, storekeeper);

    const res = await changePassword(app, current, {
      currentPassword: oldPassword,
      newPassword,
    });

    expect(res.status).toBe(204);
    expect(await useSession(app, current)).toBe(200);
    expect(await useSession(app, other)).toBe(401);
    expect(await useSession(app, annaToken)).toBe(200);
    expect(await loginStatus(app, newPassword)).toBe(200);
    expect(await loginStatus(app, oldPassword)).toBe(401);
  });

  it("changes nothing when the current password is wrong", async () => {
    const { app } = await createAppWithStorekeeper();
    const current = await signIn(app, storekeeper);
    const other = await signIn(app, storekeeper);

    const res = await changePassword(app, current, {
      currentPassword: "wrong horse battery",
      newPassword,
    });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("wrong_password");
    expect(await useSession(app, current)).toBe(200);
    expect(await useSession(app, other)).toBe(200);
    expect(await loginStatus(app, oldPassword)).toBe(200);
    expect(await loginStatus(app, newPassword)).toBe(401);
  });

  it.each<[name: string, body: object, field: string]>([
    ...invalidPasswords.map(([name, value]): [string, object, string] => [
      `${name} as the new one`,
      { currentPassword: oldPassword, newPassword: value },
      "newPassword",
    ]),
    ["no current password", { newPassword }, "currentPassword"],
    [
      "a non-string current password",
      { currentPassword: 1, newPassword },
      "currentPassword",
    ],
  ])("gives 400 for %s and changes nothing", async (_name, body, field) => {
    const { app } = await createAppWithStorekeeper();
    const token = await signIn(app, storekeeper);

    const res = await changePassword(app, token, body);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
    expect(res.body.error.message).toMatch(new RegExp(`^${field} must`));
    expect(await loginStatus(app, oldPassword)).toBe(200);
  });

  it("gives 400 without a body", async () => {
    const { app, token } = await createAppWithStorekeeper();

    const res = await request(app)
      .post("/me/password")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(400);
  });

  it("gives 401 without authentication", async () => {
    const { app } = await createAppWithStorekeeper();

    const res = await request(app)
      .post("/me/password")
      .send({ currentPassword: oldPassword, newPassword });

    expect(res.status).toBe(401);
  });

  it("is refused if the session ends while the request is being sent", async () => {
    const { app } = await createAppWithStorekeeper();
    const token = await signIn(app, storekeeper);

    const status = await sendSlowly(
      app,
      token,
      {
        method: "POST",
        path: "/me/password",
        body: { currentPassword: oldPassword, newPassword },
      },
      async () => {
        await request(app)
          .post("/logout")
          .set("Authorization", `Bearer ${token}`);
      },
    );

    expect(status).toBe(401);
    expect(await loginStatus(app, oldPassword)).toBe(200);
  });

  it("does not undo a reset that happens at the same time", async () => {
    const { app, token: annaToken } = await createAppWithStorekeeper();
    const token = await signIn(app, storekeeper);

    // The change computes two hashes and the reset one, so the reset is first.
    const [change, reset] = await Promise.all([
      changePassword(app, token, {
        currentPassword: oldPassword,
        newPassword: "chosen by the employee",
      }),
      resetPassword(app, annaToken, 2, { password: newPassword }),
    ]);

    expect(reset.status).toBe(204);
    expect(change.status).toBe(403);
    expect(await loginStatus(app, newPassword)).toBe(200);
    expect(await loginStatus(app, "chosen by the employee")).toBe(401);
  });
});

describe("POST /employees/:id/password", () => {
  it("replaces the password and ends all sessions of that employee", async () => {
    const { app, token } = await createAppWithStorekeeper();
    const earlier = [
      await signIn(app, storekeeper),
      await signIn(app, storekeeper),
    ];

    const res = await resetPassword(app, token, 2, { password: newPassword });

    expect(res.status).toBe(204);
    for (const token of earlier) {
      expect(await useSession(app, token)).toBe(401);
    }
    expect(await useSession(app, token)).toBe(200);
    expect(await loginStatus(app, newPassword)).toBe(200);
    expect(await loginStatus(app, oldPassword)).toBe(401);
  });

  it("ends the current session too when administrators reset their own", async () => {
    const { app, token } = await createAppWithStorekeeper();

    const res = await resetPassword(app, token, 1, { password: newPassword });

    expect(res.status).toBe(204);
    expect(await useSession(app, token)).toBe(401);
  });

  it("does not reactivate a deactivated employee", async () => {
    const { app, token } = await createAppWithStorekeeper();
    await patchEmployee(app, token, 2, { active: false });

    const res = await resetPassword(app, token, 2, { password: newPassword });

    expect(res.status).toBe(204);
    expect(await loginStatus(app, newPassword)).toBe(401);
    await patchEmployee(app, token, 2, { active: true });
    expect(await loginStatus(app, newPassword)).toBe(200);
  });

  it.each(invalidPasswords)(
    "gives 400 for %s and changes nothing",
    async (_name, password) => {
      const { app, token } = await createAppWithStorekeeper();

      const res = await resetPassword(app, token, 2, { password });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("invalid_input");
      expect(await loginStatus(app, oldPassword)).toBe(200);
    },
  );

  it.each(["3", "0x2", "boris.store"])(
    "gives 404 for an unknown employee: %s",
    async (id) => {
      const { app, token } = await createAppWithStorekeeper();

      const res = await resetPassword(app, token, id, {
        password: newPassword,
      });

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("employee_not_found");
    },
  );

  it("gives 403 to a storekeeper, even for themselves", async () => {
    const { app } = await createAppWithStorekeeper();
    const token = await signIn(app, storekeeper);

    const res = await resetPassword(app, token, 2, { password: newPassword });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("forbidden");
    expect(await loginStatus(app, oldPassword)).toBe(200);
  });

  it("gives 401 without authentication", async () => {
    const { app } = await createAppWithStorekeeper();

    const res = await request(app)
      .post("/employees/2/password")
      .send({ password: newPassword });

    expect(res.status).toBe(401);
  });

  // Checking a password takes a while. More logins than can be checked at once
  // are sent right after the reset, so some still wait when it is done.
  it("leaves no session from a login with the old password that was in progress", async () => {
    const { app, token } = await createAppWithStorekeeper();

    // Without `then` the request would be sent after the logins.
    const resetting = resetPassword(app, token, 2, {
      password: newPassword,
    }).then((res) => res);
    const tokens = await Promise.all(
      Array.from({ length: 9 }, () => signIn(app, storekeeper)),
    );
    const reset = await resetting;

    expect(reset.status).toBe(204);
    for (const token of tokens.filter(Boolean)) {
      expect(await useSession(app, token)).toBe(401);
    }
  });
});
