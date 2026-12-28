import { and, desc, eq, lt } from "drizzle-orm";
import type { Db } from "./db/client.js";
import { employees, movements } from "./db/schema.js";
import type { Employee } from "./employees.js";
import { findProduct, type Product } from "./products.js";
import { fromThousandths, toThousandths } from "./quantities.js";

type MovementRow = typeof movements.$inferSelect;

export interface Movement extends Pick<
  MovementRow,
  "id" | "type" | "quantity" | "note" | "createdAt"
> {
  recordedBy: Pick<Employee, "id" | "displayName">;
}

export interface NewMovement {
  type: MovementRow["type"];
  quantity: number;
  note?: string | null;
}

function toMovement(
  row: MovementRow,
  { id, displayName }: Movement["recordedBy"],
): Movement {
  return {
    id: row.id,
    type: row.type,
    quantity: fromThousandths(row.quantity),
    note: row.note,
    createdAt: row.createdAt,
    recordedBy: { id, displayName },
  };
}

// The rules for movement fields. Each function returns what is wrong with the
// value, or undefined if it is valid.

export function typeProblem(value: string) {
  const types: readonly string[] = movements.type.enumValues;
  return types.includes(value)
    ? undefined
    : `must be ${types.map((type) => `"${type}"`).join(" or ")}`;
}

const maxQuantity = 1_000_000;

export function quantityProblem(value: unknown, unit: Product["unit"]) {
  if (typeof value !== "number") {
    return "must be a number";
  }
  if (value <= 0 || value > maxQuantity) {
    return `must be greater than 0 and at most ${maxQuantity}`;
  }
  if (unit === "piece") {
    return Number.isInteger(value)
      ? undefined
      : "must be a whole number of pieces";
  }
  return fromThousandths(toThousandths(value)) === value
    ? undefined
    : "must have at most 3 decimal places";
}

export function noteProblem(value: string) {
  return [...value.trim()].length <= 500
    ? undefined
    : "must be at most 500 characters long";
}

/** The rule for a movement's id in a query, where values are strings. */
export function movementIdProblem(value: string) {
  return /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value))
    ? undefined
    : "must be a positive whole number";
}

/**
 * Records a movement of the product, made now by the employee, from values that
 * follow the rules above. Records nothing if the product is deactivated, or if
 * an issue is larger than the stock, which is then returned.
 */
export function recordMovement(
  db: Db,
  productId: number,
  employee: Employee,
  { type, quantity, note }: NewMovement,
): Movement | "deactivated" | { available: number } {
  return db.transaction((tx) => {
    const product = findProduct(tx, productId);
    if (!product?.active) {
      return "deactivated";
    }
    if (type === "issue" && quantity > product.stock) {
      return { available: product.stock };
    }
    const row = tx
      .insert(movements)
      .values({
        productId,
        type,
        quantity: toThousandths(quantity),
        note: note?.trim() || null,
        employeeId: employee.id,
        createdAt: new Date(),
      })
      .returning()
      .get();
    return toMovement(row, employee);
  });
}

const pageSize = 100;

/**
 * One page of the product's movements, newest first. If `before` is given,
 * only those older than the movement with that id.
 */
export function listMovements(
  db: Db,
  productId: number,
  before?: number,
): Movement[] {
  return db
    .select({
      movement: movements,
      recordedBy: { id: employees.id, displayName: employees.displayName },
    })
    .from(movements)
    .innerJoin(employees, eq(employees.id, movements.employeeId))
    .where(
      and(
        eq(movements.productId, productId),
        before === undefined ? undefined : lt(movements.id, before),
      ),
    )
    .orderBy(desc(movements.id))
    .limit(pageSize)
    .all()
    .map(({ movement, recordedBy }) => toMovement(movement, recordedBy));
}
