import { eq, getTableColumns, sql } from "drizzle-orm";
import type { Db } from "./db/client.js";
import { movements, products } from "./db/schema.js";
import { fromThousandths } from "./quantities.js";

export type Product = typeof products.$inferSelect & {
  /** All receipts minus all issues. */
  stock: number;
};

/** The form in which SKUs are stored and compared. */
function normalizeSku(sku: string) {
  // Upper case can bring back letters that are not in NFC.
  return sku.normalize("NFC").toUpperCase().normalize("NFC");
}

// The rules for product fields. Each function returns what is wrong with the
// value, or undefined if it is valid.

export function nameProblem(value: string) {
  return value.trim() ? undefined : "must not be blank";
}

export function skuProblem(value: string) {
  // Checks the stored form, which can differ in length from the given one.
  return /^[\p{L}0-9._/-]{1,64}$/u.test(normalizeSku(value))
    ? undefined
    : 'must be 1 to 64 characters: letters, digits, ".", "_", "-" and "/"';
}

export function unitProblem(value: string) {
  const units: readonly string[] = products.unit.enumValues;
  return units.includes(value)
    ? undefined
    : `must be one of ${units.map((unit) => `"${unit}"`).join(", ")}`;
}

export type NewProduct = Pick<Product, "name" | "sku" | "unit">;

/**
 * Adds an active product from values that follow the rules above. Returns
 * undefined if the SKU is taken.
 */
export function addProduct(
  db: Db,
  { name, sku, unit }: NewProduct,
): Product | undefined {
  // Drizzle's type leaves out that a conflict returns no row.
  const row = db
    .insert(products)
    .values({
      sku: normalizeSku(sku),
      name: name.trim(),
      unit,
      createdAt: new Date(),
    })
    .onConflictDoNothing({ target: products.sku })
    .returning()
    .get() as typeof products.$inferSelect | undefined;
  return row && { ...row, stock: 0 };
}

/** Selects products together with their stock. */
function selectProducts(db: Pick<Db, "select">) {
  const { type, quantity } = movements;
  const stock = sql`coalesce(sum(case ${type} when 'receipt' then ${quantity} when 'issue' then -${quantity} end), 0)`;
  return (
    db
      .select({
        ...getTableColumns(products),
        stock: stock.mapWith(fromThousandths),
      })
      .from(products)
      // Keeps products without movements.
      .leftJoin(movements, eq(movements.productId, products.id))
      .groupBy(products.id)
  );
}

/** The product with this id, active or not. */
export function findProduct(
  db: Pick<Db, "select">,
  id: number,
): Product | undefined {
  return selectProducts(db).where(eq(products.id, id)).get();
}

// SQLite cannot sort Cyrillic letters correctly.
const { compare } = new Intl.Collator("uk");

/**
 * Active products by name in Ukrainian alphabetical order. Those with the same
 * name are in the order they were added.
 */
export function listProducts(db: Db): Product[] {
  return selectProducts(db)
    .where(eq(products.active, true))
    .orderBy(products.id)
    .all()
    .sort((a, b) => compare(a.name, b.name));
}
