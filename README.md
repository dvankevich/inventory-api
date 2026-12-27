# inventory-api

Inventory management API for a small shop.

An Express server with a SQLite database (via Drizzle). Employees sign in and get a session; there is no stock functionality yet. Terms are defined in `GLOSSARY.md`.

## Stack

- Node.js 24.7+, TypeScript, ES modules
- Express 5
- Drizzle ORM with `better-sqlite3` (SQLite in a file)
- Vitest + supertest for tests
- ESLint + Prettier

## Getting started

```sh
npm install
cp .env.example .env   # then set ADMIN_PASSWORD in .env
npm run dev
curl localhost:3000/health
```

On an empty database the server creates the initial administrator from the `ADMIN_*` variables and does not start without them.

## Configuration

Environment variables, read from the process environment or from `.env` if it exists:

| Variable             | Default               | Description                                                                                                  |
| -------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------ |
| `PORT`               | `3000`                | Port the HTTP server listens on                                                                              |
| `DATABASE_PATH`      | `./data/inventory.db` | Path to the SQLite file                                                                                      |
| `ADMIN_USERNAME`     | none                  | Username of the initial administrator: 3 to 32 Latin letters, digits, `.`, `_` and `-`; stored in lower case |
| `ADMIN_PASSWORD`     | none                  | Password of the initial administrator: 12 to 128 characters                                                  |
| `ADMIN_DISPLAY_NAME` | none                  | Display name of the initial administrator; must not be blank                                                 |

The `ADMIN_*` variables are required while the database has no employees. If any is missing or invalid, the server exits with an error that names it. Once an employee exists they are ignored, even if they change, so `ADMIN_PASSWORD` can be removed after the first start.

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

### Authentication

Every endpoint except `GET /health` and `POST /login` requires the token of a session:

```
Authorization: Bearer <token>
```

Without a valid token every other request, including one to an unknown route, returns `401 {"error":{"code":"unauthenticated","message":"..."}}`.

A session ends when the employee signs out, after 12 hours without use, or 30 days after it was created, whichever comes first. Its token then gives the same `401`. Last use is recorded at most once every 5 minutes, so an idle session can end up to 5 minutes early. Expired sessions are deleted from the database during login.

### `GET /health`

- `200 {"status":"ok","db":"ok"}` when the server is running and the database answers.
- `503 {"status":"error","db":"error"}` when the database query fails.

### `POST /login`

Takes a JSON body with `username` (in any letter case), `password` and `mode`. The only mode so far is `"bearer"`, and it must be given.

```sh
curl localhost:3000/login -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"...","mode":"bearer"}'
```

- `200 {"token":"..."}` starts a session. An employee can have several at once.
- `400` with code `invalid_input` when the body is invalid.
- `401` with code `invalid_credentials` when the employee cannot sign in. The response does not say why.

### `POST /logout`

- `204` ends the current session: its token no longer works. The employee's other sessions keep working.

### `GET /me`

- `200 {"id":1,"username":"admin","displayName":"Administrator","role":"administrator","active":true,"createdAt":"2026-01-01T00:00:00.000Z"}` describes the signed-in employee.

### Errors

Unknown routes return `404 {"error":{"code":"not_found","message":"..."}}` to signed-in employees. Requests that cannot be read, such as malformed JSON, return a 4xx status with code `invalid_input`. Unhandled errors return `500 {"error":{"code":"internal","message":"Internal Server Error"}}`.

## Project layout

```
src/
  app.ts          createApp(db): the Express app, without listen
  server.ts       reads config, opens the database, runs migrations, creates
                  the initial administrator, listens
  config.ts       environment variables
  errors.ts       error responses, 404 and error handlers
  authentication.ts         requires a valid token
  employees.ts              employee data and its rules
  initial-administrator.ts  creates the first employee at startup
  passwords.ts              password hashing
  sessions.ts               session tokens and lifetime
  db/client.ts    opens the database and runs migrations
  db/schema.ts    Drizzle table definitions
  routes/         route handlers
tests/            Vitest + supertest tests
drizzle/          generated SQL migrations
```
