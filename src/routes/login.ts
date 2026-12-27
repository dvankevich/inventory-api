import { eq } from "drizzle-orm";
import express, {
  type Request,
  type RequestHandler,
  type Response,
  Router,
} from "express";
import type { Db } from "../db/client.js";
import { employees } from "../db/schema.js";
import { normalizeUsername } from "../employees.js";
import { sendError } from "../errors.js";
import { loginLimits } from "../login-limits.js";
import { checkOrigin } from "../origin.js";
import { verifyPassword } from "../passwords.js";
import { setSessionCookie } from "../session-cookie.js";
import { createSession, deleteExpiredSessions } from "../sessions.js";

interface LoginInput {
  username: string;
  password: string;
  mode?: "cookie" | "bearer";
}

/**
 * Lets a request through only if its body is a `LoginInput` and, in cookie
 * mode, it comes from our own web client.
 */
function checkLoginRequest(publicOrigin: string): RequestHandler {
  return (req, res, next) => {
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
    next();
  };
}

export function loginRouter(db: Db, publicOrigin: string) {
  const router = Router();
  // The limits come last, so that only real attempts reach them.
  const checks = [
    express.json(),
    checkLoginRequest(publicOrigin),
    ...loginLimits(),
  ];

  router.post("/login", checks, async (req: Request, res: Response) => {
    const { username, password, mode = "cookie" } = req.body as LoginInput;
    const employee = db
      .select()
      .from(employees)
      .where(eq(employees.username, normalizeUsername(username)))
      .get();
    // One path for every failure, so that neither the response nor its timing
    // reveals whether the username exists or is deactivated.
    const matches = await verifyPassword(password, employee?.passwordHash);
    const token =
      employee && matches ? createSession(db, employee.id) : undefined;
    if (token === undefined) {
      sendError(
        res,
        401,
        "invalid_credentials",
        "Invalid username or password",
      );
      return;
    }

    deleteExpiredSessions(db);
    if (mode === "cookie") {
      setSessionCookie(res, token);
      res.status(204).end();
      return;
    }
    res.status(200).json({ token });
  });

  return router;
}
