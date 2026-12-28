import type { Express } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import {
  createAppWithStorekeeper,
  createTestApp,
  getMovements,
  getProduct,
  getProducts,
  patchEmployee,
  patchProduct,
  postMovement,
  postProduct,
  sendSlowly,
  signIn,
  storekeeper,
} from "./helpers.js";

/** Creates the app, signs in and adds two products, with ids 1 and 2. */
async function createAppWithProducts() {
  const app = await createTestApp();
  const token = await signIn(app);
  const flour = { name: "Борошно", sku: "FL-1", unit: "kg" };
  const { body: before } = await postProduct(app, token, flour);
  await postProduct(app, token, { name: "Їжа", sku: "Ї-1", unit: "piece" });
  return { app, token, before };
}

/** Both products, with their stock and their movements. */
async function getRecords(app: Express, token: string) {
  const records = [];
  for (const id of [1, 2]) {
    const { body: product } = await getProduct(app, token, id);
    const { body: movements } = await getMovements(app, token, id);
    records.push({ product, movements });
  }
  return records;
}

describe("PATCH /products/:id", () => {
  it.each([
    { name: "Борошно житнє" },
    { sku: "FL-2" },
    { unit: "l" },
    { active: false },
    { name: "Борошно житнє", sku: "FL-2", unit: "l", active: false },
  ])("changes only the given fields: %j", async (changes) => {
    const { app, token, before } = await createAppWithProducts();
    const { body: other } = await getProduct(app, token, 2);

    const res = await patchProduct(app, token, 1, changes);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ...before, ...changes });
    expect((await getProduct(app, token, 1)).body).toEqual(res.body);
    expect((await getProduct(app, token, 2)).body).toEqual(other);
  });

  it("stores the name and the SKU in the same form as when adding", async () => {
    const { app, token } = await createAppWithProducts();

    const res = await patchProduct(app, token, 1, {
      name: " Рис ",
      // The letter й as и and a combining breve.
      sku: "чаи\u0306",
    });

    expect(res.body).toMatchObject({ name: "Рис", sku: "ЧА\u0419" });
  });

  it.each([
    ["no fields", {}],
    ["a list", []],
    ["a blank name", { name: " " }],
    ["a name of null", { name: null }],
    ["an invalid SKU", { sku: "FL 1" }],
    ["an unknown unit", { unit: "g" }],
    ["a status that is not a boolean", { active: "false" }],
    ["one invalid field of two", { name: "Рис", active: 0 }],
    ["a field that cannot be changed", { name: "Рис", stock: 5 }],
  ])("gives 400 for %s and changes nothing", async (_name, body) => {
    const { app, token } = await createAppWithProducts();
    await postMovement(app, token, 1, { type: "receipt", quantity: 2 });
    const records = await getRecords(app, token);

    const res = await patchProduct(app, token, 1, body);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
    expect(await getRecords(app, token)).toEqual(records);
  });

  it("gives 400 without a body and changes nothing", async () => {
    const { app, token } = await createAppWithProducts();
    await postMovement(app, token, 1, { type: "receipt", quantity: 2 });
    const records = await getRecords(app, token);

    const res = await request(app)
      .patch("/products/1")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
    expect(await getRecords(app, token)).toEqual(records);
  });

  it.each(["3", "0", "0x1", "FL-1"])(
    "gives 404 for an unknown product and changes nothing: %s",
    async (id) => {
      const { app, token } = await createAppWithProducts();
      await postMovement(app, token, 1, { type: "receipt", quantity: 2 });
      const records = await getRecords(app, token);

      const res = await patchProduct(app, token, id, { name: "Рис" });

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("product_not_found");
      expect(await getRecords(app, token)).toEqual(records);
    },
  );
});

describe("changing the SKU", () => {
  it.each([true, false])(
    "to that of another product gives 409 and changes nothing (active: %j)",
    async (active) => {
      const { app, token } = await createAppWithProducts();
      await postMovement(app, token, 1, { type: "receipt", quantity: 2 });
      await patchProduct(app, token, 2, { active });
      const records = await getRecords(app, token);

      const res = await patchProduct(app, token, 1, {
        name: "Рис",
        sku: "ї-1",
      });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe("sku_taken");
      expect(await getRecords(app, token)).toEqual(records);
    },
  );

  it.each(["FL-1", "fl-1"])("to its own is allowed: %s", async (sku) => {
    const { app, token, before } = await createAppWithProducts();

    const res = await patchProduct(app, token, 1, { sku });

    expect(res.status).toBe(200);
    expect(res.body).toEqual(before);
  });
});

describe("a product with movements but no stock", () => {
  async function createAppWithMovements() {
    const { app, token, before } = await createAppWithProducts();
    await postMovement(app, token, 1, { type: "receipt", quantity: 2 });
    await postMovement(app, token, 1, { type: "issue", quantity: 2 });
    return { app, token, before };
  }

  it("keeps its unit: another gives 409 and changes nothing", async () => {
    const { app, token } = await createAppWithMovements();
    const records = await getRecords(app, token);

    const res = await patchProduct(app, token, 1, { name: "Рис", unit: "l" });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("product_has_movements");
    expect(await getRecords(app, token)).toEqual(records);
  });

  it("accepts the unit it already has, and other changes", async () => {
    const { app, token, before } = await createAppWithMovements();
    const changes = { name: "Рис", sku: "R-1", unit: "kg", active: false };

    const res = await patchProduct(app, token, 1, changes);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ...before, ...changes });
  });
});

describe("a product with stock", () => {
  it("cannot be deactivated: gives 409 and changes nothing", async () => {
    const { app, token } = await createAppWithProducts();
    await postMovement(app, token, 1, { type: "receipt", quantity: 0.001 });
    const records = await getRecords(app, token);

    const res = await patchProduct(app, token, 1, {
      name: "Рис",
      active: false,
    });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("product_has_stock");
    expect(await getRecords(app, token)).toEqual(records);
  });

  it("is returned with its stock after other changes", async () => {
    const { app, token, before } = await createAppWithProducts();
    await postMovement(app, token, 1, { type: "receipt", quantity: 2.5 });
    const changes = { name: "Рис", active: true };

    const res = await patchProduct(app, token, 1, changes);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ...before, ...changes, stock: 2.5 });
  });
});

describe("a deactivated product", () => {
  it.each(["receipt", "issue"])(
    "accepts no %s: gives 409 and records nothing",
    async (type) => {
      const { app, token } = await createAppWithProducts();
      await patchProduct(app, token, 1, { active: false });

      const res = await postMovement(app, token, 1, { type, quantity: 1 });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe("product_deactivated");
      expect((await getProduct(app, token, 1)).body.stock).toBe(0);
      expect((await getMovements(app, token, 1)).body).toEqual([]);
    },
  );

  it("accepts movements after reactivation, and keeps its history", async () => {
    const { app, token } = await createAppWithProducts();
    await postMovement(app, token, 1, { type: "receipt", quantity: 2 });
    await postMovement(app, token, 1, { type: "issue", quantity: 2 });
    await patchProduct(app, token, 1, { active: false });
    const { body: history } = await getMovements(app, token, 1);
    expect(history).toHaveLength(2);

    await patchProduct(app, token, 1, { active: true });
    const res = await postMovement(app, token, 1, {
      type: "receipt",
      quantity: 3,
    });

    expect(res.status).toBe(201);
    expect((await getProduct(app, token, 1)).body.stock).toBe(3);
    expect((await getMovements(app, token, 1)).body).toEqual([
      res.body,
      ...history,
    ]);
  });
});

describe("GET /products by status", () => {
  /** Adds products out of order and deactivates two of them. */
  async function createAppWithBoth() {
    const app = await createTestApp();
    const token = await signIn(app);
    for (const [index, name] of ["Яблука", "Їжа", "Ґудзик", "Дріт"].entries()) {
      await postProduct(app, token, { name, sku: `S-${index}`, unit: "kg" });
    }
    await patchProduct(app, token, 1, { active: false });
    await patchProduct(app, token, 3, { active: false });
    return { app, token };
  }

  it.each([
    ["only active products by default", {}, ["Дріт", "Їжа"]],
    ["only active products", { active: "true" }, ["Дріт", "Їжа"]],
    ["only deactivated products", { active: "false" }, ["Ґудзик", "Яблука"]],
  ])("lists %s, by name: %j", async (_name, query, names) => {
    const { app, token } = await createAppWithBoth();

    const res = await getProducts(app, token, query);

    expect(res.status).toBe(200);
    expect(res.body.map((product: { name: string }) => product.name)).toEqual(
      names,
    );
  });

  it.each([[""], ["0"], ["FALSE"], ["all"], [["true", "false"]]])(
    "gives 400 for another value: %j",
    async (active) => {
      const { app, token } = await createAppWithBoth();

      const res = await getProducts(app, token, { active });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("invalid_input");
    },
  );
});

describe("access to product changes", () => {
  it("is open to a storekeeper", async () => {
    const { app, token } = await createAppWithStorekeeper();
    await postProduct(app, token, { name: "Рис", sku: "R-1", unit: "kg" });
    const borisToken = await signIn(app, storekeeper);

    const res = await patchProduct(app, borisToken, 1, { active: false });

    expect(res.status).toBe(200);
    expect(res.body.active).toBe(false);
  });

  it("requires authentication", async () => {
    const { app, token } = await createAppWithProducts();
    await postMovement(app, token, 1, { type: "receipt", quantity: 2 });
    const records = await getRecords(app, token);

    const res = await request(app).patch("/products/1").send({ name: "Рис" });

    expect(res.status).toBe(401);
    expect(await getRecords(app, token)).toEqual(records);
  });

  it("is refused to an employee deactivated while sending a change", async () => {
    const { app, token } = await createAppWithStorekeeper();
    await postProduct(app, token, { name: "Рис", sku: "R-1", unit: "kg" });
    const borisToken = await signIn(app, storekeeper);

    const status = await sendSlowly(
      app,
      borisToken,
      { method: "PATCH", path: "/products/1", body: { name: "Сіль" } },
      () => patchEmployee(app, token, 2, { active: false }),
    );

    expect(status).toBe(401);
    expect((await getProduct(app, token, 1)).body.name).toBe("Рис");
  });
});
