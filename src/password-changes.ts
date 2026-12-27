import { and, eq } from "drizzle-orm";
import type { Db } from "./db/client.js";
import { employees } from "./db/schema.js";
import { hashPassword, verifyPassword } from "./passwords.js";
import { endSessionsOf, type Session } from "./sessions.js";

/**
 * Replaces the password of the employee whose session it is and ends all their
 * other sessions. Returns false, changing nothing, if `currentPassword` is
 * wrong or stops being right in the meantime. The new password must follow the
 * rules.
 */
export async function changeOwnPassword(
  db: Db,
  { id: sessionId, employee }: Session,
  currentPassword: string,
  newPassword: string,
): Promise<boolean> {
  const before = db
    .select({ passwordHash: employees.passwordHash })
    .from(employees)
    .where(eq(employees.id, employee.id))
    .get();
  if (
    !before ||
    !(await verifyPassword(currentPassword, before.passwordHash))
  ) {
    return false;
  }
  const passwordHash = await hashPassword(newPassword);
  return db.transaction((tx) => {
    const { changes } = tx
      .update(employees)
      .set({ passwordHash })
      .where(
        and(
          eq(employees.id, employee.id),
          // The employee may have been deactivated, or the password reset,
          // while the hashes were computed.
          eq(employees.active, true),
          eq(employees.passwordHash, before.passwordHash),
        ),
      )
      .run();
    if (changes === 0) {
      return false;
    }
    endSessionsOf(tx, employee.id, sessionId);
    return true;
  });
}

/**
 * Sets a new password that follows the rules and ends all of the employee's
 * sessions. Returns false if there is no such employee.
 */
export async function resetPassword(
  db: Db,
  employeeId: number,
  newPassword: string,
): Promise<boolean> {
  const passwordHash = await hashPassword(newPassword);
  return db.transaction((tx) => {
    const { changes } = tx
      .update(employees)
      .set({ passwordHash })
      .where(eq(employees.id, employeeId))
      .run();
    endSessionsOf(tx, employeeId);
    return changes > 0;
  });
}
