import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const employees = sqliteTable("employees", {
  id: integer("id").primaryKey(),
  /** Always stored in lower case. */
  username: text("username").notNull().unique(),
  displayName: text("display_name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ["storekeeper", "administrator"] }).notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const sessions = sqliteTable("sessions", {
  id: integer("id").primaryKey(),
  /** SHA-256 of the token. The token itself is never stored. */
  tokenHash: text("token_hash").notNull().unique(),
  employeeId: integer("employee_id")
    .notNull()
    .references(() => employees.id),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }).notNull(),
});

export const products = sqliteTable("products", {
  id: integer("id").primaryKey(),
  /** Always stored in Unicode NFC and upper case. */
  sku: text("sku").notNull().unique(),
  name: text("name").notNull(),
  unit: text("unit", { enum: ["piece", "kg", "l", "m"] }).notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});
