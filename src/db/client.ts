import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema.js";

export type Db = ReturnType<typeof openDb>;

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../drizzle",
);

/** Opens a SQLite database at `path` (or `:memory:`). */
export function openDb(path: string) {
  if (path !== ":memory:") {
    mkdirSync(dirname(path), { recursive: true });
  }
  const sqlite = new Database(path);
  return drizzle(sqlite, { schema });
}

/** Closes the underlying SQLite connection. */
export function closeDb(db: Db) {
  db.$client.close();
}

/** Applies pending migrations from the `drizzle/` folder. */
export function runMigrations(db: Db) {
  migrate(db, { migrationsFolder });
}
