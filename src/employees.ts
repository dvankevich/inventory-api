import type { Db } from "./db/client.js";
import { employees } from "./db/schema.js";
import { hashPassword } from "./passwords.js";

type EmployeeRow = typeof employees.$inferSelect;

type Role = EmployeeRow["role"];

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

export function roleProblem(value: string) {
  const roles: readonly string[] = employees.role.enumValues;
  return roles.includes(value)
    ? undefined
    : `must be ${roles.map((role) => `"${role}"`).join(" or ")}`;
}

export interface NewEmployee {
  username: string;
  displayName: string;
  role: Role;
  password: string;
}

/**
 * Adds an active employee from values that follow the rules above. Returns
 * undefined if the username is taken.
 */
export async function addEmployee(
  db: Db,
  { username, displayName, role, password }: NewEmployee,
): Promise<Employee | undefined> {
  // Drizzle's type leaves out that a conflict returns no row.
  const row = db
    .insert(employees)
    .values({
      username: normalizeUsername(username),
      displayName: displayName.trim(),
      passwordHash: await hashPassword(password),
      role,
      createdAt: new Date(),
    })
    .onConflictDoNothing({ target: employees.username })
    .returning()
    .get() as EmployeeRow | undefined;
  return row && toEmployee(row);
}

/** All employees, including deactivated ones, in the order they were added. */
export function listEmployees(db: Db): Employee[] {
  return db
    .select()
    .from(employees)
    .orderBy(employees.id)
    .all()
    .map(toEmployee);
}
