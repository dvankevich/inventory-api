import { createHash, randomBytes } from "node:crypto";
import { and, eq, lte, ne, not, or } from "drizzle-orm";
import type { Db } from "./db/client.js";
import { employees, sessions } from "./db/schema.js";
import { type Employee, toEmployee } from "./employees.js";

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

/** A session ends after this long without use. */
const idleLifetime = 12 * hour;

/** A session ends this long after it was created, however often it is used. */
const maximumLifetime = 30 * day;

/** Last use is written at most this often, to spare a write on every request. */
const lastUseInterval = 5 * minute;

/** A valid session and the active employee it belongs to. */
export interface Session {
  id: number;
  employee: Employee;
}

/** The condition that a session has expired by `now`. */
function hasExpired(now: number) {
  return or(
    lte(sessions.lastUsedAt, new Date(now - idleLifetime)),
    lte(sessions.createdAt, new Date(now - maximumLifetime)),
  )!;
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Starts a session and returns its token, which cannot be recovered later.
 * Returns undefined if the employee is not active or `passwordHash`, which the
 * caller has checked, is no longer theirs: both may have changed during that
 * check. Nothing can run between this check and the insert, because both are
 * synchronous.
 */
export function createSession(
  db: Db,
  { id: employeeId, passwordHash }: { id: number; passwordHash: string },
): string | undefined {
  const employee = db
    .select({ active: employees.active, passwordHash: employees.passwordHash })
    .from(employees)
    .where(eq(employees.id, employeeId))
    .get();
  if (!employee?.active || employee.passwordHash !== passwordHash) {
    return undefined;
  }
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  db.insert(sessions)
    .values({
      tokenHash: hashToken(token),
      employeeId,
      createdAt: now,
      lastUsedAt: now,
    })
    .run();
  return token;
}

/** Returns the valid session that the token belongs to and records its use. */
export function findSession(db: Db, token: string): Session | undefined {
  const now = Date.now();
  const row = db
    .select({
      id: sessions.id,
      lastUsedAt: sessions.lastUsedAt,
      employee: employees,
    })
    .from(sessions)
    .innerJoin(employees, eq(sessions.employeeId, employees.id))
    .where(
      and(
        eq(sessions.tokenHash, hashToken(token)),
        not(hasExpired(now)),
        eq(employees.active, true),
      ),
    )
    .get();
  if (!row) {
    return undefined;
  }
  if (now - row.lastUsedAt.getTime() >= lastUseInterval) {
    db.update(sessions)
      .set({ lastUsedAt: new Date(now) })
      .where(eq(sessions.id, row.id))
      .run();
  }
  return { id: row.id, employee: toEmployee(row.employee) };
}

/** Deletes every expired session, whichever employee it belongs to. */
export function deleteExpiredSessions(db: Db) {
  db.delete(sessions).where(hasExpired(Date.now())).run();
}

export function endSession(db: Db, id: number) {
  db.delete(sessions).where(eq(sessions.id, id)).run();
}

/** Ends the employee's sessions, except the one with the id `except`, if given. */
export function endSessionsOf(
  db: Pick<Db, "delete">,
  employeeId: number,
  except?: number,
) {
  db.delete(sessions)
    .where(
      and(
        eq(sessions.employeeId, employeeId),
        except === undefined ? undefined : ne(sessions.id, except),
      ),
    )
    .run();
}
