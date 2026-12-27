import express from "express";
import { requireAuthentication } from "./authentication.js";
import type { Db } from "./db/client.js";
import { errorHandler, notFoundHandler } from "./errors.js";
import { healthRouter } from "./routes/health.js";
import { loginRouter } from "./routes/login.js";
import { logoutRouter } from "./routes/logout.js";
import { meRouter } from "./routes/me.js";

export function createApp(db: Db) {
  const app = express();
  // The only public routes. Naming the method here keeps every other method on
  // these paths, OPTIONS included, behind authentication.
  app.get("/health", healthRouter(db));
  app.post("/login", loginRouter(db));
  // Every route below this line requires authentication.
  app.use(requireAuthentication(db));
  app.use(logoutRouter(db));
  app.use(meRouter());
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
