import express, { type Request, type Response, Router } from "express";
import { currentEmployee, requireAuthentication } from "../authentication.js";
import type { Db } from "../db/client.js";
import { sendError } from "../errors.js";
import {
  booleanRule,
  checkBody,
  checkChanges,
  checkFields,
  idFromPath,
  type Rule,
  stringRule,
} from "../input.js";
import {
  listMovements,
  movementIdProblem,
  type NewMovement,
  noteProblem,
  quantityProblem,
  recordMovement,
  typeProblem,
} from "../movements.js";
import {
  addProduct,
  changeProduct,
  findProduct,
  listProducts,
  nameProblem,
  type NewProduct,
  type Product,
  type ProductChanges,
  skuProblem,
  unitProblem,
} from "../products.js";

const newProductRules: Record<keyof NewProduct, Rule> = {
  name: stringRule(nameProblem),
  sku: stringRule(skuProblem),
  unit: stringRule(unitProblem),
};

const changeRules: Record<keyof ProductChanges, Rule> = {
  ...newProductRules,
  active: booleanRule,
};

function newMovementRules(
  unit: Product["unit"],
): Record<keyof NewMovement, Rule> {
  const noteRule = stringRule(noteProblem);
  return {
    type: stringRule(typeProblem),
    quantity: (value) => quantityProblem(value, unit),
    note: (value) => (value == null ? undefined : noteRule(value)),
  };
}

const activeRule = stringRule((value) =>
  ["true", "false"].includes(value) ? undefined : 'must be "true" or "false"',
);

const listRules: [string, Rule][] = [
  ["active", (value) => (value === undefined ? undefined : activeRule(value))],
];

const movementIdRule = stringRule(movementIdProblem);

const historyRules: [string, Rule][] = [
  [
    "before",
    (value) => (value === undefined ? undefined : movementIdRule(value)),
  ],
];

function sendProductNotFound(res: Response) {
  sendError(res, 404, "product_not_found", "Product not found");
}

function sendSkuTaken(res: Response) {
  sendError(res, 409, "sku_taken", "SKU is already taken");
}

export function productsRouter(db: Db, publicOrigin: string) {
  const router = Router();
  // The session may have ended while the body was arriving.
  const readBody = [express.json(), requireAuthentication(db, publicOrigin)];

  router.get("/products", (req, res) => {
    if (!checkFields(res, listRules, req.query)) {
      return;
    }
    res.status(200).json(listProducts(db, req.query.active !== "false"));
  });

  router.post(
    "/products",
    readBody,
    checkBody(newProductRules),
    (req: Request, res: Response) => {
      const product = addProduct(db, req.body as NewProduct);
      if (!product) {
        sendSkuTaken(res);
        return;
      }
      res.status(201).json(product);
    },
  );

  router.get("/products/:id", (req, res) => {
    const product = findProduct(db, idFromPath(req));
    if (!product) {
      sendProductNotFound(res);
      return;
    }
    res.status(200).json(product);
  });

  router.patch(
    "/products/:id",
    readBody,
    checkChanges(changeRules),
    (req: Request<{ id: string }>, res: Response) => {
      const result = changeProduct(
        db,
        idFromPath(req),
        req.body as ProductChanges,
      );
      if (result === "not_found") {
        sendProductNotFound(res);
        return;
      }
      if (result === "sku_taken") {
        sendSkuTaken(res);
        return;
      }
      if (result === "has_movements") {
        sendError(
          res,
          409,
          "product_has_movements",
          "The unit of a product with movements cannot be changed",
        );
        return;
      }
      if (result === "has_stock") {
        sendError(
          res,
          409,
          "product_has_stock",
          "A product with stock cannot be deactivated",
        );
        return;
      }
      res.status(200).json(result);
    },
  );

  router.get("/products/:id/movements", (req, res) => {
    const product = findProduct(db, idFromPath(req));
    if (!product) {
      sendProductNotFound(res);
      return;
    }
    if (!checkFields(res, historyRules, req.query)) {
      return;
    }
    const { before } = req.query as { before?: string };
    res
      .status(200)
      .json(listMovements(db, product.id, before ? Number(before) : undefined));
  });

  router.post(
    "/products/:id/movements",
    readBody,
    (req: Request<{ id: string }>, res: Response) => {
      const product = findProduct(db, idFromPath(req));
      if (!product) {
        sendProductNotFound(res);
        return;
      }
      const rules = Object.entries(newMovementRules(product.unit));
      if (!checkFields(res, rules, req.body ?? {})) {
        return;
      }
      const result = recordMovement(
        db,
        product.id,
        currentEmployee(res),
        req.body as NewMovement,
      );
      if (result === "deactivated") {
        sendError(
          res,
          409,
          "product_deactivated",
          "The product is deactivated and accepts no movements",
        );
        return;
      }
      if ("available" in result) {
        sendError(
          res,
          409,
          "insufficient_stock",
          `Not enough in stock: ${result.available} ${product.unit} available`,
        );
        return;
      }
      res.status(201).json(result);
    },
  );

  return router;
}
