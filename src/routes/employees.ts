import express, { type RequestHandler, Router } from "express";
import { requireAdministrator } from "../authentication.js";
import type { Db } from "../db/client.js";
import {
  addEmployee,
  displayNameProblem,
  listEmployees,
  type NewEmployee,
  passwordProblem,
  roleProblem,
  usernameProblem,
} from "../employees.js";
import { sendError } from "../errors.js";

const newEmployeeRules = {
  username: usernameProblem,
  displayName: displayNameProblem,
  role: roleProblem,
  password: passwordProblem,
} satisfies Record<keyof NewEmployee, (value: string) => string | undefined>;

/** Lets a request through only if its body is a `NewEmployee`. */
const checkNewEmployee: RequestHandler = (req, res, next) => {
  const body = req.body ?? {};
  const problems = Object.entries(newEmployeeRules).flatMap(([name, rule]) => {
    const value: unknown = body[name];
    const problem =
      typeof value === "string" ? rule(value) : "must be a string";
    return problem ? [`${name} ${problem}`] : [];
  });
  if (problems.length > 0) {
    sendError(res, 400, "invalid_input", problems.join("; "));
    return;
  }
  next();
};

export function employeesRouter(db: Db) {
  const router = Router();
  // Covers every path under /employees, so that new routes are protected too.
  router.use("/employees", requireAdministrator);

  router.get("/employees", (_req, res) => {
    res.status(200).json(listEmployees(db));
  });

  router.post(
    "/employees",
    express.json(),
    checkNewEmployee,
    async (req, res) => {
      const employee = await addEmployee(db, req.body as NewEmployee);
      if (!employee) {
        sendError(res, 409, "username_taken", "Username is already taken");
        return;
      }
      res.status(201).json(employee);
    },
  );

  return router;
}
