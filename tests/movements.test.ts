import type { Express } from "express";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  administrator,
  createAppWithStorekeeper,
  createTestApp,
  getMovements,
  getProduct,
  getProducts,
  patchEmployee,
  postMovement,
  postProduct,
  sendSlowly,
  signIn,
  storekeeper,
} from "./helpers.js";

const start = new Date("2026-03-01T08:00:00.000Z");

afterEach(() => {
  vi.useRealTimers();
});

/** Creates the app, signs in and adds a product, which has id 1. */
async function createAppWithProduct(unit = "kg") {
  const app = await createTestApp();
  const token = await signIn(app);
  await postProduct(app, token, { name: "Борошно", sku: "FL-1", unit });
  return { app, token };
}

async function getStock(app: Express, token: string, id = 1) {
  return (await getProduct(app, token, id)).body.stock as unknown;
}

/** Checks that the product with id 1 has neither stock nor movements. */
async function expectNothingRecorded(app: Express, token: string) {
  expect(await getStock(app, token)).toBe(0);
  expect((await getMovements(app, token, 1)).body).toEqual([]);
}

describe("POST /products/:id/movements", () => {
  it("records a receipt, which adds to the stock", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: start });
    const { app, token } = await createAppWithProduct();
    expect(await getStock(app, token)).toBe(0);

    const res = await postMovement(app, token, 1, {
      type: "receipt",
      quantity: 2.5,
      note: "Перша поставка",
    });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: 1,
      type: "receipt",
      quantity: 2.5,
      note: "Перша поставка",
      createdAt: "2026-03-01T08:00:00.000Z",
      recordedBy: { id: 1, displayName: administrator.displayName },
    });
    expect(await getStock(app, token)).toBe(2.5);
  });
});

describe("stock", () => {
  it("adds up decimal quantities exactly", async () => {
    const { app, token } = await createAppWithProduct();

    await postMovement(app, token, 1, { type: "receipt", quantity: 0.1 });
    await postMovement(app, token, 1, { type: "receipt", quantity: 0.2 });

    expect(await getStock(app, token)).toBe(0.3);
  });

  it("is receipts minus issues, separately for each product", async () => {
    const { app, token } = await createAppWithProduct();
    await postProduct(app, token, { name: "Рис", sku: "R-1", unit: "kg" });
    await postProduct(app, token, { name: "Сіль", sku: "S-1", unit: "kg" });
    await postMovement(app, token, 1, { type: "receipt", quantity: 10 });
    await postMovement(app, token, 2, { type: "receipt", quantity: 7 });
    await postMovement(app, token, 1, { type: "issue", quantity: 2.125 });
    await postMovement(app, token, 1, { type: "receipt", quantity: 1 });

    const { body: list } = await getProducts(app, token);

    const stocks = list.map(({ name, stock }: Record<string, unknown>) => [
      name,
      stock,
    ]);
    expect(stocks).toEqual([
      ["Борошно", 8.875],
      ["Рис", 7],
      ["Сіль", 0],
    ]);
    expect(await getStock(app, token, 1)).toBe(8.875);
    expect(await getStock(app, token, 2)).toBe(7);
  });

  it("can be issued completely, and the product stays in the list", async () => {
    const { app, token } = await createAppWithProduct();
    await postMovement(app, token, 1, { type: "receipt", quantity: 0.3 });

    const res = await postMovement(app, token, 1, {
      type: "issue",
      quantity: 0.3,
    });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ type: "issue", quantity: 0.3 });
    const { body: list } = await getProducts(app, token);
    expect(list).toHaveLength(1);
    expect(list[0].stock).toBe(0);
  });
});

describe("an issue larger than the stock", () => {
  it("gives 409 with the available quantity and records nothing", async () => {
    const { app, token } = await createAppWithProduct();
    await postMovement(app, token, 1, { type: "receipt", quantity: 2.5 });

    const res = await postMovement(app, token, 1, {
      type: "issue",
      quantity: 2.501,
    });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("insufficient_stock");
    expect(res.body.error.message).toMatch(/\b2\.5 kg\b/);
    expect(await getStock(app, token)).toBe(2.5);
  });

  it("gives 409 for a product without movements", async () => {
    const { app, token } = await createAppWithProduct();

    const res = await postMovement(app, token, 1, {
      type: "issue",
      quantity: 0.001,
    });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("insufficient_stock");
    expect(await getStock(app, token)).toBe(0);
  });
});

describe("the quantity", () => {
  it.each([
    ["kg", 0.001],
    ["l", 1.234],
    ["m", 999_999.999],
    ["kg", 1_000_000],
    ["piece", 1],
    ["piece", 1_000_000],
  ])("in %s can be %d", async (unit, quantity) => {
    const { app, token } = await createAppWithProduct(unit);

    const res = await postMovement(app, token, 1, {
      type: "receipt",
      quantity,
    });

    expect(res.status).toBe(201);
    expect(res.body.quantity).toBe(quantity);
    expect(await getStock(app, token)).toBe(quantity);
  });

  it.each([
    ["kg", 0],
    ["kg", -1],
    ["kg", 0.0001],
    ["kg", 1.0005],
    ["l", 1.2345],
    ["m", 0.1234],
    ["kg", 1_000_000.001],
    ["piece", 1.5],
    ["piece", 0.001],
    ["piece", 1_000_001],
    ["kg", "1"],
    ["kg", null],
    ["kg", undefined],
    ["kg", [1]],
  ])("in %s cannot be %j", async (unit, quantity) => {
    const { app, token } = await createAppWithProduct(unit);

    const res = await postMovement(app, token, 1, {
      type: "receipt",
      quantity,
    });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
    expect(res.body.error.message).toMatch(/^quantity must/);
    await expectNothingRecorded(app, token);
  });
});

describe("the note", () => {
  it.each([
    ["is trimmed", "  Бій \n", "Бій"],
    ["is null if missing", undefined, null],
    ["is null if null", null, null],
    ["is null if empty", "", null],
    ["is null if blank", " \t\n", null],
    [
      "can have 500 characters besides the spaces around it",
      ` ${"ї".repeat(500)} `,
      "ї".repeat(500),
    ],
    ["can have 500 emoji", "📦".repeat(500), "📦".repeat(500)],
  ])("%s", async (_name, note, returned) => {
    const { app, token } = await createAppWithProduct();

    const res = await postMovement(app, token, 1, {
      type: "receipt",
      quantity: 1,
      note,
    });

    expect(res.status).toBe(201);
    expect(res.body.note).toBe(returned);
  });
});

describe("POST /products/:id/movements with invalid input", () => {
  it.each([
    ["a missing type", { type: undefined }, ["type"]],
    ["an unknown type", { type: "sale" }, ["type"]],
    ["a type in a list", { type: ["receipt"] }, ["type"]],
    ["a long note", { note: "a".repeat(501) }, ["note"]],
    ["a non-string note", { note: 5 }, ["note"]],
    [
      "several invalid fields",
      { type: "", quantity: 0, note: false },
      ["type", "quantity", "note"],
    ],
  ])(
    "gives 400 for %s, naming the fields, and records nothing",
    async (_name, change, fields) => {
      const { app, token } = await createAppWithProduct();

      const res = await postMovement(app, token, 1, {
        type: "receipt",
        quantity: 1,
        ...change,
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("invalid_input");
      const message: string = res.body.error.message;
      expect(message.match(/\w+(?= must)/g)).toEqual(fields);
      await expectNothingRecorded(app, token);
    },
  );

  it("gives 400 without a body", async () => {
    const { app, token } = await createAppWithProduct();

    const res = await request(app)
      .post("/products/1/movements")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
    await expectNothingRecorded(app, token);
  });

  it.each(["2", "0", "0x1", "FL-1"])(
    "gives 404 for an unknown product: %s",
    async (id) => {
      const { app, token } = await createAppWithProduct();

      const res = await postMovement(app, token, id, {
        type: "receipt",
        quantity: 1,
      });

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("product_not_found");
      await expectNothingRecorded(app, token);
    },
  );
});

describe("the author and the time", () => {
  it("are the signed-in employee and now, even if the body gives others", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: start });
    const { app, token } = await createAppWithStorekeeper();
    await postProduct(app, token, { name: "Рис", sku: "R-1", unit: "kg" });
    const borisToken = await signIn(app, storekeeper);

    const res = await postMovement(app, borisToken, 1, {
      type: "receipt",
      quantity: 1,
      id: 50,
      productId: 9,
      employeeId: 1,
      recordedBy: { id: 1, displayName: "Anna Admin" },
      createdAt: "2020-01-01T00:00:00.000Z",
    });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: 1,
      type: "receipt",
      quantity: 1,
      note: null,
      createdAt: "2026-03-01T08:00:00.000Z",
      recordedBy: { id: 2, displayName: "Boris Store" },
    });
    expect(await getStock(app, token)).toBe(1);
  });
});

describe("access to movements", () => {
  it("is open to a storekeeper", async () => {
    const { app } = await createAppWithStorekeeper();
    const token = await signIn(app, storekeeper);
    await postProduct(app, token, { name: "Рис", sku: "R-1", unit: "kg" });

    const receipt = await postMovement(app, token, 1, {
      type: "receipt",
      quantity: 3,
    });
    const issue = await postMovement(app, token, 1, {
      type: "issue",
      quantity: 1,
    });

    expect(receipt.status).toBe(201);
    expect(issue.status).toBe(201);
    expect(await getStock(app, token)).toBe(2);
  });

  it("requires authentication", async () => {
    const { app, token } = await createAppWithProduct();

    const res = await request(app)
      .post("/products/1/movements")
      .send({ type: "receipt", quantity: 1 });

    expect(res.status).toBe(401);
    await expectNothingRecorded(app, token);
  });

  it("is refused to an employee deactivated while sending a movement", async () => {
    const { app, token } = await createAppWithStorekeeper();
    await postProduct(app, token, { name: "Рис", sku: "R-1", unit: "kg" });
    const borisToken = await signIn(app, storekeeper);

    const status = await sendSlowly(
      app,
      borisToken,
      {
        method: "POST",
        path: "/products/1/movements",
        body: { type: "receipt", quantity: 1 },
      },
      () => patchEmployee(app, token, 2, { active: false }),
    );

    expect(status).toBe(401);
    await expectNothingRecorded(app, token);
  });
});
