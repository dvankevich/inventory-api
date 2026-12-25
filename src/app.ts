import express from "express";
import type { Db } from "./db/client.js";
import { errorHandler, notFoundHandler } from "./errors.js";
import { healthRouter } from "./routes/health.js";

export function createApp(db: Db) {
  const app = express();
  app.use(healthRouter(db));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
