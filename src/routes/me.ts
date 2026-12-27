import { Router } from "express";
import { currentEmployee } from "../authentication.js";

export function meRouter() {
  const router = Router();

  router.get("/me", (_req, res) => {
    res.status(200).json(currentEmployee(res));
  });

  return router;
}
