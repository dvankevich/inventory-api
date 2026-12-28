import type { Express } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import {
  createAppWithStorekeeper,
  createTestApp,
  getMovements,
  patchEmployee,
  postMovement,
  postProduct,
  signIn,
  storekeeper,
} from "./helpers.js";

/** Adds two products, which have ids 1 and 2. */
async function addProducts(app: Express, token: string) {
  await postProduct(app, token, { name: "Борошно", sku: "FL-1", unit: "kg" });
  await postProduct(app, token, { name: "Рис", sku: "R-1", unit: "kg" });
}

/** Creates the app, signs in and adds two products. */
async function createAppWithProducts() {
  const app = await createTestApp();
  const token = await signIn(app);
  await addProducts(app, token);
  return { app, token };
}

function idsOf(movements: { id: number }[]) {
  return movements.map(({ id }) => id);
}

describe("GET /products/:id/movements", () => {
  it("lists the product's movements as recorded, newest first", async () => {
    const { app, token } = await createAppWithProducts();
    const { body: receipt } = await postMovement(app, token, 1, {
      type: "receipt",
      quantity: 2.5,
      note: "Залишок",
    });
    await postMovement(app, token, 2, { type: "receipt", quantity: 7 });
    const { body: issue } = await postMovement(app, token, 1, {
      type: "issue",
      quantity: 0.125,
    });

    const res = await getMovements(app, token, 1);

    expect(res.status).toBe(200);
    expect(idsOf(res.body)).toEqual([3, 1]);
    expect(res.body).toEqual([issue, receipt]);
  });

  it("gives an empty array for a product without movements", async () => {
    const { app, token } = await createAppWithProducts();
    await postMovement(app, token, 1, { type: "receipt", quantity: 1 });

    const res = await getMovements(app, token, 2);

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it("does not have a refused issue", async () => {
    const { app, token } = await createAppWithProducts();
    await postMovement(app, token, 1, { type: "receipt", quantity: 1 });
    const refused = await postMovement(app, token, 1, {
      type: "issue",
      quantity: 1.001,
    });
    expect(refused.status).toBe(409);

    const res = await getMovements(app, token, 1);

    expect(idsOf(res.body)).toEqual([1]);
  });

  it("shows the author's current name, also after they are deactivated", async () => {
    const { app, token } = await createAppWithStorekeeper();
    await addProducts(app, token);
    const borisToken = await signIn(app, storekeeper);
    await postMovement(app, borisToken, 1, { type: "receipt", quantity: 1 });
    await postMovement(app, token, 1, { type: "receipt", quantity: 1 });
    await patchEmployee(app, token, 2, {
      displayName: "Boris Renamed",
      active: false,
    });

    const res = await getMovements(app, token, 1);

    const authors = res.body.map(
      ({ recordedBy }: { recordedBy: unknown }) => recordedBy,
    );
    expect(authors).toEqual([
      { id: 1, displayName: "Anna Admin" },
      { id: 2, displayName: "Boris Renamed" },
    ]);
  });

  it.each(["3", "0", "0x1", "FL-1"])(
    "gives 404 for an unknown product: %s",
    async (id) => {
      const { app, token } = await createAppWithProducts();

      const res = await getMovements(app, token, id);

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("product_not_found");
    },
  );
});

describe("paging through the movement history", () => {
  it("gives 100 movements at a time, with none skipped or repeated", async () => {
    const { app, token } = await createAppWithProducts();
    const expected: number[] = [];
    for (let i = 0; i < 101; i++) {
      const { body } = await postMovement(app, token, 1, {
        type: "receipt",
        quantity: 1,
      });
      expected.unshift(body.id);
      // Leaves gaps between the ids of the first product's movements.
      if (i % 20 === 0) {
        await postMovement(app, token, 2, { type: "receipt", quantity: 1 });
      }
    }

    const first = await getMovements(app, token, 1);
    const second = await getMovements(app, token, 1, {
      before: first.body.at(-1).id,
    });
    const third = await getMovements(app, token, 1, {
      before: second.body.at(-1).id,
    });

    expect(first.body).toHaveLength(100);
    expect(second.status).toBe(200);
    expect(second.body).toHaveLength(1);
    expect([...idsOf(first.body), ...idsOf(second.body)]).toEqual(expected);
    expect(third.status).toBe(200);
    expect(third.body).toEqual([]);
  }, 20_000);

  it.each([
    ["empty", ""],
    ["zero", "0"],
    ["negative", "-1"],
    ["a fraction", "1.5"],
    ["not a number", "abc"],
    ["in another notation", "0x2"],
    ["too large", "9".repeat(30)],
    ["given twice", ["1", "2"]],
  ])("gives 400 if `before` is %s", async (_name, before) => {
    const { app, token } = await createAppWithProducts();

    const res = await getMovements(app, token, 1, { before });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
    expect(res.body.error.message).toMatch(/^before must/);
  });
});

describe("access to the movement history", () => {
  it("is open to a storekeeper", async () => {
    const { app, token } = await createAppWithStorekeeper();
    await addProducts(app, token);
    await postMovement(app, token, 1, { type: "receipt", quantity: 1 });
    const borisToken = await signIn(app, storekeeper);

    const res = await getMovements(app, borisToken, 1);

    expect(res.status).toBe(200);
    expect(idsOf(res.body)).toEqual([1]);
  });

  it("requires authentication", async () => {
    const { app } = await createAppWithProducts();

    const res = await request(app).get("/products/1/movements");

    expect(res.status).toBe(401);
  });
});
