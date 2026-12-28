import express from "express";
import { requireAuthentication } from "./authentication.js";
import type { Config } from "./config.js";
import type { Db } from "./db/client.js";
import { errorHandler, notFoundHandler } from "./errors.js";
import { employeesRouter } from "./routes/employees.js";
import { healthRouter } from "./routes/health.js";
import { loginRouter } from "./routes/login.js";
import { logoutRouter } from "./routes/logout.js";
import { meRouter } from "./routes/me.js";
import { productsRouter } from "./routes/products.js";

export function createApp(
  db: Db,
  { publicOrigin, trustedProxy }: Pick<Config, "publicOrigin" | "trustedProxy">,
) {
  const app = express();
  app.set("trust proxy", trustedProxy);
  // The only public routes. Naming the method here keeps every other method on
  // these paths, OPTIONS included, behind authentication.
  app.get("/health", healthRouter(db));
  app.post("/login", loginRouter(db, publicOrigin));
  // Every route below this line requires authentication.
  app.use(requireAuthentication(db, publicOrigin));
  app.use(logoutRouter(db));
  app.use(meRouter(db, publicOrigin));
  app.use(employeesRouter(db, publicOrigin));
  app.use(productsRouter(db, publicOrigin));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
