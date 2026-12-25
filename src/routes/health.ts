import { Router } from "express";
import { sql } from "drizzle-orm";
import type { Db } from "../db/client.js";

export function healthRouter(db: Db) {
  const router = Router();

  router.get("/health", (_req, res) => {
    try {
      db.get(sql`select 1`);
    } catch (err) {
      console.error("Health check: database query failed", err);
      res.status(503).json({ status: "error", db: "error" });
      return;
    }
    res.status(200).json({ status: "ok", db: "ok" });
  });

  return router;
}
