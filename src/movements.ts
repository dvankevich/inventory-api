import type { Db } from "./db/client.js";
import { movements } from "./db/schema.js";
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

/**
 * Records a movement of the product, made now by the employee, from values that
 * follow the rules above. Records nothing and returns the stock if an issue is
 * larger than it.
 */
export function recordMovement(
  db: Db,
  productId: number,
  { id: employeeId, displayName }: Employee,
  { type, quantity, note }: NewMovement,
): Movement | { available: number } {
  return db.transaction((tx) => {
    if (type === "issue") {
      const available = findProduct(tx, productId)?.stock ?? 0;
      if (quantity > available) {
        return { available };
      }
    }
    const row = tx
      .insert(movements)
      .values({
        productId,
        type,
        quantity: toThousandths(quantity),
        note: note?.trim() || null,
        employeeId,
        createdAt: new Date(),
      })
      .returning()
      .get();
    return {
      id: row.id,
      type: row.type,
      quantity: fromThousandths(row.quantity),
      note: row.note,
      createdAt: row.createdAt,
      recordedBy: { id: employeeId, displayName },
    };
  });
}
