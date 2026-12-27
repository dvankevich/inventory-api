import express, {
  type Request,
  type RequestHandler,
  type Response,
  Router,
} from "express";
import {
  requireAdministrator,
  requireAuthentication,
} from "../authentication.js";
import type { Db } from "../db/client.js";
import {
  activeProblem,
  addEmployee,
  changeEmployee,
  displayNameProblem,
  type EmployeeChanges,
  listEmployees,
  type NewEmployee,
  passwordProblem,
  roleProblem,
  usernameProblem,
} from "../employees.js";
import { sendError } from "../errors.js";
import { checkBody, checkFields, type Rule, stringRule } from "../input.js";
import { resetPassword } from "../password-changes.js";

const newEmployeeRules: Record<keyof NewEmployee, Rule> = {
  username: stringRule(usernameProblem),
  displayName: stringRule(displayNameProblem),
  role: stringRule(roleProblem),
  password: stringRule(passwordProblem),
};

const changeRules: Record<keyof EmployeeChanges, Rule> = {
  displayName: newEmployeeRules.displayName,
  role: newEmployeeRules.role,
  active: activeProblem,
};

/**
 * Lets a request through only if its body is an `EmployeeChanges` with at least
 * one field. Other fields are refused rather than ignored, so that nobody
 * believes they were changed.
 */
const checkEmployeeChanges: RequestHandler = (req, res, next) => {
  const body = req.body ?? {};
  const names = Object.keys(body);
  const given = Object.entries(changeRules).filter(([name]) =>
    names.includes(name),
  );
  if (given.length === 0 || given.length < names.length) {
    const allowed = Object.keys(changeRules).join(", ");
    sendError(
      res,
      400,
      "invalid_input",
      `The body must have at least one of these fields and no others: ${allowed}`,
    );
    return;
  }
  if (checkFields(res, given, body)) {
    next();
  }
};

/** The id in the path. NaN, which no employee has, if it is not a number. */
function employeeId(req: Request<{ id: string }>) {
  // Digits only: `Number` would also accept forms such as "0x2".
  return /^\d+$/.test(req.params.id) ? Number(req.params.id) : NaN;
}

function sendEmployeeNotFound(res: Response) {
  sendError(res, 404, "employee_not_found", "Employee not found");
}

export function employeesRouter(db: Db, publicOrigin: string) {
  const router = Router();
  // The body can arrive long after the request was let through. Checking again
  // refuses a sender who was demoted or deactivated in the meantime.
  const readBody = [
    express.json(),
    requireAuthentication(db, publicOrigin),
    requireAdministrator,
  ];
  // Covers every path under /employees, so that new routes are protected too.
  router.use("/employees", requireAdministrator);

  router.get("/employees", (_req, res) => {
    res.status(200).json(listEmployees(db));
  });

  router.post(
    "/employees",
    readBody,
    checkBody(newEmployeeRules),
    async (req: Request, res: Response) => {
      const employee = await addEmployee(db, req.body as NewEmployee);
      if (!employee) {
        sendError(res, 409, "username_taken", "Username is already taken");
        return;
      }
      res.status(201).json(employee);
    },
  );

  router.patch(
    "/employees/:id",
    readBody,
    checkEmployeeChanges,
    (req: Request<{ id: string }>, res: Response) => {
      const result = changeEmployee(
        db,
        employeeId(req),
        req.body as EmployeeChanges,
      );
      if (result === "not_found") {
        sendEmployeeNotFound(res);
        return;
      }
      if (result === "last_administrator") {
        sendError(
          res,
          409,
          "last_administrator",
          "The last active administrator cannot be deactivated or demoted",
        );
        return;
      }
      res.status(200).json(result);
    },
  );

  router.post(
    "/employees/:id/password",
    readBody,
    checkBody({ password: newEmployeeRules.password }),
    async (req: Request<{ id: string }>, res: Response) => {
      const { password } = req.body as { password: string };
      if (!(await resetPassword(db, employeeId(req), password))) {
        sendEmployeeNotFound(res);
        return;
      }
      res.status(204).end();
    },
  );

  return router;
}
