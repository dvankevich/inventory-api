import { and, eq, ne } from "drizzle-orm";
import type { Db } from "./db/client.js";
import { employees, sessions } from "./db/schema.js";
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

// The rules for employee fields. Each function returns what is wrong with the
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

export function activeProblem(value: unknown) {
  return typeof value === "boolean" ? undefined : "must be true or false";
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

/** What can be changed about an employee. The username cannot. */
export interface EmployeeChanges {
  displayName?: string;
  role?: Role;
  active?: boolean;
}

/**
 * Changes the given fields to values that follow the rules above. Deactivation
 * also ends all of the employee's sessions. Changes nothing if there is no such
 * employee or if no active administrator would remain.
 */
export function changeEmployee(
  db: Db,
  id: number,
  { displayName, role, active }: EmployeeChanges,
): Employee | "not_found" | "last_administrator" {
  return db.transaction((tx) => {
    const before = tx
      .select()
      .from(employees)
      .where(eq(employees.id, id))
      .get();
    if (!before) {
      return "not_found";
    }
    const after = {
      displayName: displayName?.trim() ?? before.displayName,
      role: role ?? before.role,
      active: active ?? before.active,
    };
    if (isActiveAdministrator(before) && !isActiveAdministrator(after)) {
      const another = tx
        .select({ id: employees.id })
        .from(employees)
        .where(
          and(
            ne(employees.id, id),
            eq(employees.role, "administrator"),
            eq(employees.active, true),
          ),
        )
        .limit(1)
        .get();
      if (!another) {
        return "last_administrator";
      }
    }

    tx.update(employees).set(after).where(eq(employees.id, id)).run();
    if (!after.active) {
      tx.delete(sessions).where(eq(sessions.employeeId, id)).run();
    }
    return toEmployee({ ...before, ...after });
  });
}

function isActiveAdministrator({
  role,
  active,
}: Pick<EmployeeRow, "role" | "active">) {
  return role === "administrator" && active;
}
