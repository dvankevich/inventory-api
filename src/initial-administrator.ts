import {
  type InitialAdministratorConfig,
  InvalidSettingsError,
} from "./config.js";
import type { Db } from "./db/client.js";
import { employees } from "./db/schema.js";
import {
  addEmployee,
  displayNameProblem,
  passwordProblem,
  usernameProblem,
} from "./employees.js";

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

  const administrator = await addEmployee(db, {
    username,
    displayName,
    role: "administrator",
    password,
  });
  if (!administrator) {
    throw new Error("Another employee was added during initialisation");
  }
}
