import express, { type Request, type Response, Router } from "express";
import {
  currentEmployee,
  currentSession,
  requireAuthentication,
} from "../authentication.js";
import type { Db } from "../db/client.js";
import { passwordProblem } from "../employees.js";
import { sendError } from "../errors.js";
import { checkBody, type Rule, stringRule } from "../input.js";
import { passwordChangeLimit } from "../login-limits.js";
import { changeOwnPassword } from "../password-changes.js";

interface PasswordChange {
  currentPassword: string;
  newPassword: string;
}

const passwordChangeRules: Record<keyof PasswordChange, Rule> = {
  // Any string: a wrong password is refused when it is checked.
  currentPassword: stringRule(() => undefined),
  newPassword: stringRule(passwordProblem),
};

export function meRouter(db: Db, publicOrigin: string) {
  const router = Router();

  router.get("/me", (_req, res) => {
    res.status(200).json(currentEmployee(res));
  });

  router.post(
    "/me/password",
    express.json(),
    // The session may have ended while the body was arriving.
    requireAuthentication(db, publicOrigin),
    checkBody(passwordChangeRules),
    // Comes last, so that only real attempts reach it.
    passwordChangeLimit(),
    async (req: Request, res: Response) => {
      const { currentPassword, newPassword } = req.body as PasswordChange;
      const changed = await changeOwnPassword(
        db,
        currentSession(res),
        currentPassword,
        newPassword,
      );
      if (!changed) {
        // Not 401, which would tell the client that its session has ended.
        sendError(res, 403, "wrong_password", "Current password is wrong");
        return;
      }
      res.status(204).end();
    },
  );

  return router;
}
