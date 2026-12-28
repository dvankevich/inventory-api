import request from "supertest";
import { describe, expect, it } from "vitest";
import {
  createAppWithStorekeeper,
  createTestApp,
  getProduct,
  getProducts,
  patchEmployee,
  patchProduct,
  postProduct,
  sendSlowly,
  signIn,
  storekeeper,
} from "./helpers.js";

const createdAt = expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/);

const flour = { name: "Борошно", sku: "FL-1", unit: "kg" };

/** Creates the app and signs in. */
async function signInToTestApp() {
  const app = await createTestApp();
  return { app, token: await signIn(app) };
}

describe("POST /products", () => {
  it("adds an active product", async () => {
    const { app, token } = await signInToTestApp();

    const res = await postProduct(app, token, flour);

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: 1,
      sku: "FL-1",
      name: "Борошно",
      unit: "kg",
      active: true,
      createdAt,
      stock: 0,
    });
  });

  it("removes spaces around the name", async () => {
    const { app, token } = await signInToTestApp();

    const res = await postProduct(app, token, { ...flour, name: " Рис " });

    expect(res.status).toBe(201);
    expect(res.body.name).toBe("Рис");
  });

  it("accepts a name that another product has", async () => {
    const { app, token } = await signInToTestApp();
    await postProduct(app, token, flour);

    const res = await postProduct(app, token, { ...flour, sku: "FL-2" });

    expect(res.status).toBe(201);
    expect(res.body.name).toBe(flour.name);
  });

  it.each(["piece", "kg", "l", "m"])("accepts the unit %s", async (unit) => {
    const { app, token } = await signInToTestApp();

    const res = await postProduct(app, token, { ...flour, unit });

    expect(res.status).toBe(201);
    expect(res.body.unit).toBe(unit);
  });

  it.each([
    ["Latin letters", "ab-1", "AB-1"],
    ["Cyrillic letters", "їжа-ґ1", "ЇЖА-Ґ1"],
    ["letters of another alphabet", "ωμέγα", "ΩΜΈΓΑ"],
    // The letter й as и and a combining breve.
    ["decomposed letters", "чаи\u0306", "ЧА\u0419"],
    ["every punctuation mark allowed", "a.b_c-d/e", "A.B_C-D/E"],
    ["one character", "7", "7"],
    ["64 characters", "ї".repeat(64), "Ї".repeat(64)],
  ])("stores an SKU with %s", async (_name, sku, stored) => {
    const { app, token } = await signInToTestApp();

    const res = await postProduct(app, token, { ...flour, sku });

    expect(res.status).toBe(201);
    expect(res.body.sku).toBe(stored);
  });
});

describe("POST /products with invalid input", () => {
  it.each([
    ["a missing name", { name: undefined }, ["name"]],
    ["a non-string name", { name: 5 }, ["name"]],
    ["a blank name", { name: " \t" }, ["name"]],
    ["a missing SKU", { sku: undefined }, ["sku"]],
    ["a non-string SKU", { sku: 12345 }, ["sku"]],
    ["an empty SKU", { sku: "" }, ["sku"]],
    ["a long SKU", { sku: "a".repeat(65) }, ["sku"]],
    ["an SKU with a space inside", { sku: "FL 1" }, ["sku"]],
    ["an SKU with spaces around it", { sku: " FL-1 " }, ["sku"]],
    ["an SKU with a line break", { sku: "FL-1\n" }, ["sku"]],
    ["an SKU with another character", { sku: "FL#1" }, ["sku"]],
    ["a missing unit", { unit: undefined }, ["unit"]],
    ["an unknown unit", { unit: "g" }, ["unit"]],
    ["a unit in upper case", { unit: "KG" }, ["unit"]],
    ["a unit in a list", { unit: ["kg"] }, ["unit"]],
    [
      "several invalid fields",
      { name: "", sku: "FL 1", unit: "g" },
      ["name", "sku", "unit"],
    ],
  ])(
    "gives 400 for %s, naming the fields, and adds nothing",
    async (_name, change, fields) => {
      const { app, token } = await signInToTestApp();

      const res = await postProduct(app, token, { ...flour, ...change });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("invalid_input");
      const message: string = res.body.error.message;
      expect(message.match(/\w+(?= must)/g)).toEqual(fields);
      expect((await getProducts(app, token)).body).toEqual([]);
    },
  );

  it("gives 400 without a body", async () => {
    const { app, token } = await signInToTestApp();

    const res = await request(app)
      .post("/products")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("invalid_input");
  });
});

describe("POST /products with a taken SKU", () => {
  it.each([
    ["the same SKU", "FL-1", "FL-1"],
    ["another letter case", "FL-1", "fl-1"],
    ["another letter case in Cyrillic", "їжа-1", "ЇЖА-1"],
    ["another Unicode form", "ча\u0439", "чаи\u0306"],
  ])("gives 409 for %s and adds nothing", async (_name, taken, sku) => {
    const { app, token } = await signInToTestApp();
    const { body: product } = await postProduct(app, token, {
      ...flour,
      sku: taken,
    });

    const res = await postProduct(app, token, { name: "Рис", sku, unit: "m" });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("sku_taken");
    expect((await getProducts(app, token)).body).toEqual([product]);
  });

  it("gives 409 for the SKU of a deactivated product and adds nothing", async () => {
    const { app, token } = await signInToTestApp();
    await postProduct(app, token, flour);
    const { body: product } = await patchProduct(app, token, 1, {
      active: false,
    });

    const res = await postProduct(app, token, { ...flour, name: "Рис" });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("sku_taken");
    expect((await getProducts(app, token)).body).toEqual([]);
    const deactivated = await getProducts(app, token, { active: "false" });
    expect(deactivated.body).toEqual([product]);
  });
});

describe("GET /products", () => {
  it("lists products by name in Ukrainian alphabetical order", async () => {
    const { app, token } = await signInToTestApp();
    const sorted = [
      "Гречка",
      "ґудзик",
      "Дріт",
      "Ефір",
      "Єдиний клей",
      "Замок",
      "Изюм",
      "Ірис",
      "їжа",
      "Йод",
      "Яблука",
    ];
    // Neither the order of the names nor its reverse.
    const added = [...sorted.slice(5), ...sorted.slice(0, 5).reverse()];
    for (const [index, name] of added.entries()) {
      await postProduct(app, token, { ...flour, name, sku: `S-${index}` });
    }

    const res = await getProducts(app, token);

    expect(res.status).toBe(200);
    const names = res.body.map((product: { name: string }) => product.name);
    expect(names).toEqual(sorted);
  });

  it("lists products with the same name in the order they were added", async () => {
    const { app, token } = await signInToTestApp();
    for (const sku of ["C", "A", "B"]) {
      await postProduct(app, token, { ...flour, sku });
    }

    const res = await getProducts(app, token);

    const skus = res.body.map((product: { sku: string }) => product.sku);
    expect(skus).toEqual(["C", "A", "B"]);
  });
});

describe("GET /products/:id", () => {
  it("returns the product", async () => {
    const { app, token } = await signInToTestApp();
    await postProduct(app, token, flour);
    const { body: rice } = await postProduct(app, token, {
      name: "Рис",
      sku: "R-1",
      unit: "kg",
    });

    const res = await getProduct(app, token, rice.id);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(rice);
  });

  it.each(["2", "0", "-1", "1.0", "0x1", "FL-1", "9".repeat(30)])(
    "gives 404 for an unknown product: %s",
    async (id) => {
      const { app, token } = await signInToTestApp();
      await postProduct(app, token, flour);

      const res = await getProduct(app, token, id);

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe("product_not_found");
    },
  );
});

describe("access to products", () => {
  it("is open to a storekeeper", async () => {
    const { app } = await createAppWithStorekeeper();
    const token = await signIn(app, storekeeper);

    const added = await postProduct(app, token, flour);
    const list = await getProducts(app, token);
    const single = await getProduct(app, token, 1);

    expect(added.status).toBe(201);
    expect(list.status).toBe(200);
    expect(list.body).toEqual([added.body]);
    expect(single.status).toBe(200);
  });

  it.each([
    ["get", "/products"],
    ["post", "/products"],
    ["get", "/products/1"],
  ] as const)(
    "requires authentication: %s %s gives 401",
    async (method, path) => {
      const app = await createTestApp();

      const res = await request(app)[method](path);

      expect(res.status).toBe(401);
    },
  );

  it("is refused to an employee deactivated while sending a product", async () => {
    const { app, token } = await createAppWithStorekeeper();
    const borisToken = await signIn(app, storekeeper);

    const status = await sendSlowly(
      app,
      borisToken,
      { method: "POST", path: "/products", body: flour },
      () => patchEmployee(app, token, 2, { active: false }),
    );

    expect(status).toBe(401);
    expect((await getProducts(app, token)).body).toEqual([]);
  });
});
