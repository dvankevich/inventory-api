import express, { type Request, type Response, Router } from "express";
import { requireAuthentication } from "../authentication.js";
import type { Db } from "../db/client.js";
import { sendError } from "../errors.js";
import { checkBody, idFromPath, type Rule, stringRule } from "../input.js";
import {
  addProduct,
  findProduct,
  listProducts,
  nameProblem,
  type NewProduct,
  skuProblem,
  unitProblem,
} from "../products.js";

const newProductRules: Record<keyof NewProduct, Rule> = {
  name: stringRule(nameProblem),
  sku: stringRule(skuProblem),
  unit: stringRule(unitProblem),
};

export function productsRouter(db: Db, publicOrigin: string) {
  const router = Router();

  router.get("/products", (_req, res) => {
    res.status(200).json(listProducts(db));
  });

  router.post(
    "/products",
    express.json(),
    // The session may have ended while the body was arriving.
    requireAuthentication(db, publicOrigin),
    checkBody(newProductRules),
    (req: Request, res: Response) => {
      const product = addProduct(db, req.body as NewProduct);
      if (!product) {
        sendError(res, 409, "sku_taken", "SKU is already taken");
        return;
      }
      res.status(201).json(product);
    },
  );

  router.get("/products/:id", (req, res) => {
    const product = findProduct(db, idFromPath(req));
    if (!product) {
      sendError(res, 404, "product_not_found", "Product not found");
      return;
    }
    res.status(200).json(product);
  });

  return router;
}
