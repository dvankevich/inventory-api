import { openDb, runMigrations } from "../src/db/client.js";

/** Opens an in-memory database with all migrations applied. */
export function openTestDb() {
  const db = openDb(":memory:");
  runMigrations(db);
  return db;
}
