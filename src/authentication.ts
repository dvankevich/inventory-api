import type { RequestHandler, Response } from "express";
import type { Db } from "./db/client.js";
import type { Employee } from "./employees.js";
import { sendError } from "./errors.js";
import { findSessionEmployee } from "./sessions.js";

/** Lets a request through only with the token of a valid session. */
export function requireAuthentication(db: Db): RequestHandler {
  return (req, res, next) => {
    const token = /^Bearer +(\S+)$/i.exec(req.get("Authorization") ?? "")?.[1];
    const employee = token && findSessionEmployee(db, token);
    if (!employee) {
      sendError(res, 401, "unauthenticated", "Authentication required");
      return;
    }
    res.locals.employee = employee;
    next();
  };
}

/** The signed-in employee. Only for routes behind `requireAuthentication`. */
export function currentEmployee(res: Response): Employee {
  return res.locals.employee as Employee;
}
