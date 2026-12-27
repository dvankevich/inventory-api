import type { RequestHandler, Response } from "express";
import type { Db } from "./db/client.js";
import type { Employee } from "./employees.js";
import { sendError } from "./errors.js";
import { checkOrigin } from "./origin.js";
import { readSessionCookie } from "./session-cookie.js";
import { findSession, type Session } from "./sessions.js";

/** Methods that change nothing, so a forged request does no harm. */
const safeMethods = ["GET", "HEAD", "OPTIONS"];

/**
 * Lets a request through only with the token of a valid session, and refuses
 * requests that another site may have forged using the session cookie.
 */
export function requireAuthentication(
  db: Db,
  publicOrigin: string,
): RequestHandler {
  return (req, res, next) => {
    // If the header is present, it alone decides, even if it is invalid.
    const authorization = req.get("Authorization");
    const byCookie = authorization === undefined;
    const token = byCookie
      ? readSessionCookie(req)
      : /^Bearer +(\S+)$/i.exec(authorization)?.[1];
    const session = token && findSession(db, token);
    if (!session) {
      sendError(res, 401, "unauthenticated", "Authentication required");
      return;
    }
    // Browsers attach the cookie by themselves, but never a bearer token.
    if (
      byCookie &&
      !safeMethods.includes(req.method) &&
      !checkOrigin(req, res, publicOrigin)
    ) {
      return;
    }
    res.locals.session = session;
    res.locals.byCookie = byCookie;
    next();
  };
}

/** The current session. Only for routes behind `requireAuthentication`. */
export function currentSession(res: Response): Session {
  return res.locals.session as Session;
}

/**
 * Whether the token came in the session cookie. Only for routes behind
 * `requireAuthentication`.
 */
export function isAuthenticatedByCookie(res: Response): boolean {
  return res.locals.byCookie as boolean;
}

/** The signed-in employee. Only for routes behind `requireAuthentication`. */
export function currentEmployee(res: Response): Employee {
  return currentSession(res).employee;
}

/**
 * Lets a request through only if the signed-in employee is an administrator.
 * Only for routes behind `requireAuthentication`.
 */
export const requireAdministrator: RequestHandler = (_req, res, next) => {
  if (currentEmployee(res).role !== "administrator") {
    sendError(res, 403, "forbidden", "Only for administrators");
    return;
  }
  next();
};
