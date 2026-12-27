import { createHash, randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { Db } from "./db/client.js";
import { employees, sessions } from "./db/schema.js";
import { type Employee, toEmployee } from "./employees.js";

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/** Starts a session and returns its token, which cannot be recovered later. */
export function createSession(db: Db, employeeId: number): string {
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

/** Returns the active employee whose session the token belongs to. */
export function findSessionEmployee(
  db: Db,
  token: string,
): Employee | undefined {
  const row = db
    .select({ employee: employees })
    .from(sessions)
    .innerJoin(employees, eq(sessions.employeeId, employees.id))
    .where(
      and(eq(sessions.tokenHash, hashToken(token)), eq(employees.active, true)),
    )
    .get();
  return row && toEmployee(row.employee);
}
