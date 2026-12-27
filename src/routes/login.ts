import { eq } from "drizzle-orm";
import express, { Router } from "express";
import type { Db } from "../db/client.js";
import { employees } from "../db/schema.js";
import { normalizeUsername } from "../employees.js";
import { sendError } from "../errors.js";
import { checkOrigin } from "../origin.js";
import { verifyPassword } from "../passwords.js";
import { setSessionCookie } from "../session-cookie.js";
import { createSession, deleteExpiredSessions } from "../sessions.js";

export function loginRouter(db: Db, publicOrigin: string) {
  const router = Router();

  router.post("/login", express.json(), async (req, res) => {
    const { username, password, mode = "cookie" } = req.body ?? {};
    if (typeof username !== "string" || typeof password !== "string") {
      sendError(
        res,
        400,
        "invalid_input",
        "username and password must be strings",
      );
      return;
    }
    if (mode !== "cookie" && mode !== "bearer") {
      sendError(res, 400, "invalid_input", 'mode must be "cookie" or "bearer"');
      return;
    }
    if (mode === "cookie" && !checkOrigin(req, res, publicOrigin)) {
      return;
    }

    const employee = db
      .select()
      .from(employees)
      .where(eq(employees.username, normalizeUsername(username)))
      .get();
    // One path for every failure, so that neither the response nor its timing
    // reveals whether the username exists or is deactivated.
    const matches = await verifyPassword(password, employee?.passwordHash);
    if (!employee || !employee.active || !matches) {
      sendError(
        res,
        401,
        "invalid_credentials",
        "Invalid username or password",
      );
      return;
    }

    deleteExpiredSessions(db);
    const token = createSession(db, employee.id);
    if (mode === "cookie") {
      setSessionCookie(res, token);
      res.status(204).end();
      return;
    }
    res.status(200).json({ token });
  });

  return router;
}
