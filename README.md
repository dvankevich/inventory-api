# inventory-api

Inventory management API for a small shop.

This is the project skeleton: an Express server with a SQLite database (via Drizzle), automated tests, and a health endpoint. There is no business logic yet.

## Stack

- Node.js 24+, TypeScript, ES modules
- Express 5
- Drizzle ORM with `better-sqlite3` (SQLite in a file)
- Vitest + supertest for tests
- ESLint + Prettier

## Getting started

```sh
npm install
cp .env.example .env   # optional: defaults work without it
npm run dev
curl localhost:3000/health
```

## Configuration

Environment variables, read from the process environment or from `.env` if it exists:

| Variable        | Default               | Description                     |
| --------------- | --------------------- | ------------------------------- |
| `PORT`          | `3000`                | Port the HTTP server listens on |
| `DATABASE_PATH` | `./data/inventory.db` | Path to the SQLite file         |

## Scripts

| Script                | What it does                                     |
| --------------------- | ------------------------------------------------ |
| `npm run dev`         | Start the server with reload on file changes     |
| `npm run build`       | Compile TypeScript to `dist/`                    |
| `npm start`           | Run the compiled server                          |
| `npm test`            | Run the test suite                               |
| `npm run typecheck`   | Type-check without emitting                      |
| `npm run lint`        | Lint with ESLint                                 |
| `npm run format`      | Format with Prettier                             |
| `npm run db:generate` | Generate a SQL migration from `src/db/schema.ts` |

## Database migrations

Tables are defined in `src/db/schema.ts`. After changing it, run `npm run db:generate` and commit the new files in `drizzle/`. The server applies pending migrations on startup.

## API

### `GET /health`

- `200 {"status":"ok","db":"ok"}` when the server is running and the database answers.
- `503 {"status":"error","db":"error"}` when the database query fails.

### Errors

Unknown routes return `404 {"error":{"code":"not_found","message":"..."}}`. Unhandled errors return `500 {"error":{"code":"internal","message":"Internal Server Error"}}`.

## Project layout

```
src/
  app.ts          createApp(db): the Express app, without listen
  server.ts       reads config, opens the database, runs migrations, listens
  config.ts       environment variables
  errors.ts       404 and error handlers
  db/client.ts    opens the database and runs migrations
  db/schema.ts    Drizzle table definitions
  routes/         route handlers
tests/            Vitest + supertest tests
drizzle/          generated SQL migrations
```
