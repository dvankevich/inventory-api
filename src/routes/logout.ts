import { Router } from "express";
import { currentSession, isAuthenticatedByCookie } from "../authentication.js";
import type { Db } from "../db/client.js";
import { clearSessionCookie } from "../session-cookie.js";
import { endSession } from "../sessions.js";

export function logoutRouter(db: Db) {
  const router = Router();

  router.post("/logout", (_req, res) => {
    endSession(db, currentSession(res).id);
    if (isAuthenticatedByCookie(res)) {
      clearSessionCookie(res);
    }
    res.status(204).end();
  });

  return router;
}
