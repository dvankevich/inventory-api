import type { Request, RequestHandler, Response } from "express";
import { sendError } from "./errors.js";

/** The id in the path. NaN, which no record has, if it is not a number. */
export function idFromPath(req: Request<{ id: string }>) {
  // Digits only: `Number` would also accept forms such as "0x2".
  return /^\d+$/.test(req.params.id) ? Number(req.params.id) : NaN;
}

/** Returns what is wrong with the value, or undefined if it is valid. */
export type Rule = (value: unknown) => string | undefined;

/** Applies a rule for strings to a value of any type. */
export function stringRule(rule: (value: string) => string | undefined): Rule {
  return (value) =>
    typeof value === "string" ? rule(value) : "must be a string";
}

export const booleanRule: Rule = (value) =>
  typeof value === "boolean" ? undefined : "must be true or false";

/**
 * Whether the fields follow the rules. Otherwise a 400 that names every invalid
 * field has been sent.
 */
export function checkFields(
  res: Response,
  rules: [name: string, rule: Rule][],
  values: Record<string, unknown>,
) {
  const problems = rules.flatMap(([name, rule]) => {
    const problem = rule(values[name]);
    return problem ? [`${name} ${problem}`] : [];
  });
  if (problems.length === 0) {
    return true;
  }
  sendError(res, 400, "invalid_input", problems.join("; "));
  return false;
}

/** Lets a request through only if every field in its body follows its rule. */
export function checkBody(rules: Record<string, Rule>): RequestHandler {
  return (req, res, next) => {
    if (checkFields(res, Object.entries(rules), req.body ?? {})) {
      next();
    }
  };
}

/**
 * Lets a request through only if its body has at least one of the fields that
 * have a rule, and each follows its rule. Other fields are refused rather than
 * ignored, so that nobody believes they were changed.
 */
export function checkChanges(rules: Record<string, Rule>): RequestHandler {
  return (req, res, next) => {
    const body = req.body ?? {};
    const names = Object.keys(body);
    const given = Object.entries(rules).filter(([name]) =>
      names.includes(name),
    );
    if (given.length === 0 || given.length < names.length) {
      const allowed = Object.keys(rules).join(", ");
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
}
