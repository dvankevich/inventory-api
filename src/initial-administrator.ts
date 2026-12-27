import type { InitialAdministratorConfig } from "./config.js";
import type { Db } from "./db/client.js";
import { employees } from "./db/schema.js";
import {
  displayNameProblem,
  normalizeUsername,
  passwordProblem,
  usernameProblem,
} from "./employees.js";
import { hashPassword } from "./passwords.js";

/** Its message names the invalid variables but never contains their values. */
export class InvalidSettingsError extends Error {}

/**
 * Creates the initial administrator if there are no employees at all.
 * Otherwise does nothing, whatever the settings are.
 */
export async function createInitialAdministrator(
  db: Db,
  {
    username = "",
    password = "",
    displayName = "",
  }: InitialAdministratorConfig,
) {
  if (db.select({ id: employees.id }).from(employees).limit(1).get()) {
    return;
  }

  const problems = Object.entries({
    ADMIN_USERNAME: usernameProblem(username),
    ADMIN_PASSWORD: passwordProblem(password),
    ADMIN_DISPLAY_NAME: displayNameProblem(displayName),
  }).filter(([, problem]) => problem);
  if (problems.length > 0) {
    throw new InvalidSettingsError(
      [
        "The database has no employees, and the settings for the initial administrator are missing or invalid:",
        ...problems.map(([name, problem]) => `- ${name} ${problem}`),
      ].join("\n"),
    );
  }

  db.insert(employees)
    .values({
      username: normalizeUsername(username),
      displayName: displayName.trim(),
      passwordHash: await hashPassword(password),
      role: "administrator",
      createdAt: new Date(),
    })
    .run();
}
