import type { RequestHandler, Response } from "express";
import type { Db } from "./db/client.js";
import type { Employee } from "./employees.js";
import { sendError } from "./errors.js";
import { findSession, type Session } from "./sessions.js";

/** Lets a request through only with the token of a valid session. */
export function requireAuthentication(db: Db): RequestHandler {
  return (req, res, next) => {
    const token = /^Bearer +(\S+)$/i.exec(req.get("Authorization") ?? "")?.[1];
    const session = token && findSession(db, token);
    if (!session) {
      sendError(res, 401, "unauthenticated", "Authentication required");
      return;
    }
    res.locals.session = session;
    next();
  };
}

/** The current session. Only for routes behind `requireAuthentication`. */
export function currentSession(res: Response): Session {
  return res.locals.session as Session;
}

/** The signed-in employee. Only for routes behind `requireAuthentication`. */
export function currentEmployee(res: Response): Employee {
  return currentSession(res).employee;
}
