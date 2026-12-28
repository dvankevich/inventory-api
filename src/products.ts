import { eq } from "drizzle-orm";
import type { Db } from "./db/client.js";
import { products } from "./db/schema.js";

export type Product = typeof products.$inferSelect;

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
  return db
    .insert(products)
    .values({
      sku: normalizeSku(sku),
      name: name.trim(),
      unit,
      createdAt: new Date(),
    })
    .onConflictDoNothing({ target: products.sku })
    .returning()
    .get() as Product | undefined;
}

/** The product with this id, active or not. */
export function findProduct(db: Db, id: number): Product | undefined {
  return db.select().from(products).where(eq(products.id, id)).get();
}

// SQLite cannot sort Cyrillic letters correctly.
const { compare } = new Intl.Collator("uk");

/**
 * Active products by name in Ukrainian alphabetical order. Those with the same
 * name are in the order they were added.
 */
export function listProducts(db: Db): Product[] {
  return db
    .select()
    .from(products)
    .where(eq(products.active, true))
    .orderBy(products.id)
    .all()
    .sort((a, b) => compare(a.name, b.name));
}
