import type { employees } from "./db/schema.js";

type EmployeeRow = typeof employees.$inferSelect;

/** An employee without the password hash: safe to return to clients. */
export type Employee = Omit<EmployeeRow, "passwordHash">;

export function toEmployee(row: EmployeeRow): Employee {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    role: row.role,
    active: row.active,
    createdAt: row.createdAt,
  };
}

/** The form in which usernames are stored and looked up. */
export function normalizeUsername(username: string) {
  return username.toLowerCase();
}

// The rules for new employees. Each function returns what is wrong with the
// value, or undefined if it is valid. The text never contains the value.

export function usernameProblem(value: string) {
  return /^[A-Za-z0-9._-]{3,32}$/.test(value)
    ? undefined
    : 'must be 3 to 32 characters: Latin letters, digits, ".", "_" and "-"';
}

export function passwordProblem(value: string) {
  const length = [...value].length;
  return length >= 12 && length <= 128
    ? undefined
    : "must be 12 to 128 characters long";
}

export function displayNameProblem(value: string) {
  return value.trim() ? undefined : "must not be blank";
}
