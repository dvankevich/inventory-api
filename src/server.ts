import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { closeDb, openDb, runMigrations } from "./db/client.js";
import {
  createInitialAdministrator,
  InvalidSettingsError,
} from "./initial-administrator.js";

const config = loadConfig();
const db = openDb(config.databasePath);
runMigrations(db);
try {
  await createInitialAdministrator(db, config.initialAdministrator);
} catch (err) {
  console.error(err instanceof InvalidSettingsError ? err.message : err);
  closeDb(db);
  process.exit(1);
}

const server = createApp(db).listen(config.port, () => {
  console.log(`inventory-api listening on port ${config.port}`);
});

function shutdown(signal: NodeJS.Signals) {
  console.log(`Received ${signal}, shutting down`);
  server.close((err) => {
    closeDb(db);
    if (err) {
      console.error(err);
      process.exit(1);
    }
    process.exit(0);
  });
}

process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
