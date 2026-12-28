# inventory-api

Inventory management API for a small shop.

An Express server with a SQLite database (via Drizzle). Employees sign in, keep a list of the products the warehouse works with, and record receipts and issues, from which the API calculates the stock. Terms are defined in `GLOSSARY.md`.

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

| Variable             | Default                   | Description                                                                                                  |
| -------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `PORT`               | `3000`                    | Port the HTTP server listens on                                                                              |
| `DATABASE_PATH`      | `./data/inventory.db`     | Path to the SQLite file                                                                                      |
| `PUBLIC_ORIGIN`      | `http://localhost:<PORT>` | Origin of the web client; see [Browsers](#browsers)                                                          |
| `TRUSTED_PROXY`      | `loopback`                | Reverse proxies that report the client address; see [Login limits](#login-limits)                            |
| `ADMIN_USERNAME`     | none                      | Username of the initial administrator: 3 to 32 Latin letters, digits, `.`, `_` and `-`; stored in lower case |
| `ADMIN_PASSWORD`     | none                      | Password of the initial administrator: 12 to 128 characters                                                  |
| `ADMIN_DISPLAY_NAME` | none                      | Display name of the initial administrator; must not be blank                                                 |

`PUBLIC_ORIGIN` must be written exactly as browsers send it: `http` or `https`, a host in lower case, a port only if it is not the default one, and no path or trailing slash, for example `https://inventory.example`. The server exits with an error if it is not.

`TRUSTED_PROXY` is a comma-separated list of IP addresses, subnets such as `10.0.0.0/8`, and the names `loopback`, `linklocal` and `uniquelocal`. The server exits with an error if it is anything else.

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

Every endpoint except `GET /health` and `POST /login` requires the token of a session. There are two ways to hold it, chosen by `mode` at login:

| Mode               | For                               | `POST /login` returns the token in | Requests send it in              |
| ------------------ | --------------------------------- | ---------------------------------- | -------------------------------- |
| `cookie` (default) | Browsers                          | the `__Host-session` cookie        | the cookie, added by the browser |
| `bearer`           | Scanners, mobile apps and scripts | the response body                  | `Authorization: Bearer <token>`  |

If a request has an `Authorization` header, it alone decides and the cookie is ignored: an invalid header gives `401` even with a valid cookie.

Without a valid token every other request, including one to an unknown route, returns `401 {"error":{"code":"unauthenticated","message":"..."}}`.

A session ends when the employee signs out, is deactivated or gets a new password (see [`POST /me/password`](#post-mepassword) for the exception), after 12 hours without use, or 30 days after it was created, whichever comes first. Its token then gives the same `401`. Last use is recorded at most once every 5 minutes, so an idle session can end up to 5 minutes early. Expired sessions are deleted from the database during login.

#### Roles

Every employee has one role, `storekeeper` or `administrator`. Endpoints are open to both unless their description says otherwise. A storekeeper gets `403` with code `forbidden` from every path under `/employees`.

#### Browsers

The cookie is `HttpOnly; Secure; SameSite=Lax; Path=/`, so page scripts cannot read it. It has no expiry date of its own, so a browser may drop it when it closes.

`Secure` cannot be turned off, so outside `localhost` the API must be served over HTTPS, for example by a reverse proxy; otherwise browsers drop the cookie. On `localhost` plain HTTP works in Chrome and Firefox, but probably not in Safari (not verified).

To refuse requests forged by other sites, the `Origin` header must equal `PUBLIC_ORIGIN` for login in cookie mode and for every request authenticated by the cookie, except `GET`, `HEAD` and `OPTIONS`. If it differs or is missing, the response is `403` with code `invalid_origin`. The web client must therefore be on the same origin as the API. Bearer requests and login in bearer mode are not checked.

#### Login limits

To slow down password guessing, failed logins are counted over 15 minutes, starting from the first attempt, failed or not:

| Counted per                               | Failed logins allowed |
| ----------------------------------------- | --------------------- |
| username (in any case) and client address | 10                    |
| client address                            | 100                   |

After that, further attempts get `429`, even with the right password, until the 15 minutes are over. Only responses with `401` count: successful logins, invalid requests and attempts already refused with `429` do not. An attempt also counts while its password is being checked, so many logins at the same moment can be refused even if all are correct, and a login that the client abandons before the response stays counted. The counters are in memory, so a restart resets them.

The client address is that of the connection. If the connection comes from a proxy listed in `TRUSTED_PROXY`, the address is taken from the `X-Forwarded-For` header, to which the proxy must add the address without a port. The default covers a proxy on the same machine. If the proxy runs elsewhere, for example in another container, set `TRUSTED_PROXY` to its address; otherwise all clients share the proxy's address and its limits. List only proxies you control: anyone else could make up client addresses and get around the limits. For IPv6 the client's /56 network counts as its address.

### `GET /health`

- `200 {"status":"ok","db":"ok"}` when the server is running and the database answers.
- `503 {"status":"error","db":"error"}` when the database query fails.

### `POST /login`

Takes a JSON body with `username` (in any letter case), `password` and an optional `mode`: `"cookie"` (default) or `"bearer"`.

```sh
curl localhost:3000/login -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"...","mode":"bearer"}'
```

- `204` in cookie mode: starts a session and sets the cookie. The token is not in the body.
- `200 {"token":"..."}` in bearer mode: starts a session. No cookie is set.
- `400` with code `invalid_input` when the body is invalid.
- `403` with code `invalid_origin` in cookie mode when `Origin` is not `PUBLIC_ORIGIN`.
- `401` with code `invalid_credentials` when the employee cannot sign in. The response does not say why.
- `429` with code `too_many_attempts` after too many failed logins; see [Login limits](#login-limits). `Retry-After` gives the number of seconds to wait.

An employee can have several sessions at once, in either mode.

### `POST /logout`

- `204` ends the current session: its token no longer works. If the token came in the cookie, the cookie is cleared. The employee's other sessions keep working.

### `GET /me`

- `200 {"id":1,"username":"admin","displayName":"Administrator","role":"administrator","active":true,"createdAt":"2026-01-01T00:00:00.000Z"}` describes the signed-in employee.

### `POST /me/password`

Changes the signed-in employee's own password. Takes a JSON body with `currentPassword` and `newPassword`, which must be 12 to 128 characters.

- `204` when the password is changed. The current session keeps working, and all other sessions of the employee end.
- `400` with code `invalid_input` when the body is invalid.
- `403` with code `wrong_password` when `currentPassword` is wrong. Nothing is changed.
- `429` with code `too_many_attempts` after 10 wrong passwords from one employee within 15 minutes, in any of their sessions, even if `currentPassword` is now right. `Retry-After` gives the number of seconds to wait. The attempts are counted the same way as [failed logins](#login-limits), but separately: they do not affect login.

### `GET /employees`

Only for administrators.

- `200` with an array of all employees, including deactivated ones (`"active":false`), in the order they were added. Each has the same fields as in `GET /me`.

### `POST /employees`

Only for administrators. Adds an employee, who can sign in right away. Takes a JSON body in which every field is required:

| Field         | Rule                                                                                                    |
| ------------- | ------------------------------------------------------------------------------------------------------- |
| `username`    | 3 to 32 Latin letters, digits, `.`, `_` and `-`; stored in lower case; unique regardless of letter case |
| `displayName` | must not be blank; spaces around it are removed                                                         |
| `role`        | `"storekeeper"` or `"administrator"`                                                                    |
| `password`    | 12 to 128 characters                                                                                    |

```sh
curl localhost:3000/employees -H 'Authorization: Bearer <token>' \
  -H 'Content-Type: application/json' \
  -d '{"username":"boris","displayName":"Boris","role":"storekeeper","password":"..."}'
```

- `201` with the new employee, in the same form as in `GET /me`.
- `400` with code `invalid_input` when the body is invalid. The message names every invalid field.
- `409` with code `username_taken` when another employee, even a deactivated one, has the username.

### `PATCH /employees/:id`

Only for administrators. Changes an employee. Takes a JSON body with at least one of these fields; the rest stay as they are:

| Field         | Rule                                                      |
| ------------- | --------------------------------------------------------- |
| `displayName` | must not be blank; spaces around it are removed           |
| `role`        | `"storekeeper"` or `"administrator"`                      |
| `active`      | `false` deactivates the employee, `true` reactivates them |

A new role applies from the employee's next request, and their sessions go on. Deactivation ends all of the employee's sessions at once, and they cannot sign in. After reactivation they can sign in again, but the earlier sessions stay ended.

- `200` with the changed employee, in the same form as in `GET /me`.
- `400` with code `invalid_input` when the body is invalid, or has any other field, such as `username`.
- `404` with code `employee_not_found` when there is no employee with this `id`.
- `409` with code `last_administrator` when no active administrator would remain. Nothing is changed.

Employees cannot be deleted, only deactivated.

### `POST /employees/:id/password`

Only for administrators. Resets the password of an employee, for example one who forgot it. Takes a JSON body with `password`, the new one, which must be 12 to 128 characters.

- `204` when the password is set. All sessions of the employee end, including the current one if administrators reset their own password. A deactivated employee stays deactivated.
- `400` with code `invalid_input` when the body is invalid.
- `404` with code `employee_not_found` when there is no employee with this `id`.

### `GET /products`

Lists the active products, or with `?active=false` only the deactivated ones. `?active=true` is the same as no parameter.

- `200` with an array of the products, sorted by name in Ukrainian alphabetical order. Each has the same fields as in [`POST /products`](#post-products), including `stock`. Products with zero stock are listed too.
- `400` with code `invalid_input` when `active` is neither `true` nor `false`.

### `POST /products`

Adds an active product. Takes a JSON body in which every field is required:

| Field  | Rule                                                                                                                                                                    |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name` | must not be blank; spaces around it are removed; several products can have the same name                                                                                |
| `sku`  | 1 to 64 letters of any alphabet, digits, `.`, `_`, `-` and `/`, without spaces; stored in upper case and Unicode NFC; unique regardless of letter case and Unicode form |
| `unit` | `"piece"`, `"kg"`, `"l"` or `"m"`                                                                                                                                       |

```sh
curl localhost:3000/products -H 'Authorization: Bearer <token>' \
  -H 'Content-Type: application/json' \
  -d '{"name":"Борошно","sku":"fl-1","unit":"kg"}'
```

- `201 {"id":1,"sku":"FL-1","name":"Борошно","unit":"kg","active":true,"createdAt":"2026-01-01T00:00:00.000Z","stock":0}` with the new product. `stock` is the quantity in the warehouse now, in the product's unit: all receipts minus all issues. It is never negative, and changes only by [recording movements](#post-productsidmovements).
- `400` with code `invalid_input` when the body is invalid. The message names every invalid field.
- `409` with code `sku_taken` when another product, even a deactivated one, has the SKU.

### `GET /products/:id`

- `200` with the product, active or not, in the same form as in [`POST /products`](#post-products).
- `404` with code `product_not_found` when there is no product with this `id`.

### `PATCH /products/:id`

Changes a product. Takes a JSON body with at least one of these fields; the rest stay as they are:

| Field    | Rule                                                                                                  |
| -------- | ----------------------------------------------------------------------------------------------------- |
| `name`   | as in [`POST /products`](#post-products)                                                              |
| `sku`    | as in [`POST /products`](#post-products)                                                              |
| `unit`   | as in [`POST /products`](#post-products); cannot change once the product has movements                |
| `active` | `false` deactivates the product, which is possible only when its stock is zero; `true` reactivates it |

A deactivated product accepts no movements until it is reactivated. It can still be opened and changed, and its history stays available.

- `200` with the changed product, in the same form as in [`POST /products`](#post-products).
- `400` with code `invalid_input` when the body is invalid, or has any other field, such as `stock`.
- `404` with code `product_not_found` when there is no product with this `id`.
- `409` with code `sku_taken` when another product, even a deactivated one, has the SKU.
- `409` with code `product_has_movements` when the unit of a product with movements would change. Sending the unit it already has is not a change.
- `409` with code `product_has_stock` when a product with stock would be deactivated.

When a request is refused, none of its fields are changed. Products cannot be deleted, only deactivated.

### `GET /products/:id/movements`

The history of the product's movements, whether the product is active or not.

- `200` with an array of up to 100 movements, newest first. Each has the same fields as in [`POST /products/:id/movements`](#post-productsidmovements). `recordedBy` shows the employee's current display name, also after they are deactivated.
- `400` with code `invalid_input` when `before` is not a positive whole number.
- `404` with code `product_not_found` when there is no product with this `id`.

To get older movements, pass the `id` of the last one received as `before`, for example `GET /products/1/movements?before=42`, and repeat until the array is empty. Movements recorded in the meantime do not shift the pages.

### `POST /products/:id/movements`

Records a movement of the product: a receipt, which adds to its stock, or an issue, which takes from it. Takes a JSON body:

| Field      | Rule                                                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `type`     | `"receipt"` or `"issue"`                                                                                                                                     |
| `quantity` | a number greater than 0 and at most 1000000, with at most 3 decimal places for `kg`, `l` and `m` and none for `piece`; anything else is refused, not rounded |
| `note`     | optional; at most 500 characters; spaces around it are removed, and a blank note or `null` counts as none                                                    |

```sh
curl localhost:3000/products/1/movements -H 'Authorization: Bearer <token>' \
  -H 'Content-Type: application/json' \
  -d '{"type":"receipt","quantity":2.5,"note":"Opening stock"}'
```

- `201 {"id":1,"type":"receipt","quantity":2.5,"note":"Opening stock","createdAt":"2026-01-01T00:00:00.000Z","recordedBy":{"id":1,"displayName":"Administrator"}}` with the new movement. `note` is `null` if there is none. The author is always the signed-in employee and the time is the server's; other values in the body are ignored.
- `400` with code `invalid_input` when the body is invalid. The message names every invalid field.
- `404` with code `product_not_found` when there is no product with this `id`.
- `409` with code `product_deactivated` when the product is deactivated. Nothing is recorded.
- `409` with code `insufficient_stock` when an issue is larger than the stock. The message gives the available quantity. Nothing is recorded.

Movements cannot be changed or deleted. To correct a mistake, record an opposite movement of the same quantity and say in its `note` what it corrects: an issue for a mistaken receipt, a receipt for a mistaken issue. Then record the right movement, if there is one. A mistaken receipt can be corrected this way only while enough of the product is still in stock.

### Errors

Unknown routes return `404 {"error":{"code":"not_found","message":"..."}}` to signed-in employees, except that a storekeeper gets `403` under `/employees`; see [Roles](#roles). Requests that cannot be read, such as malformed JSON, return a 4xx status with code `invalid_input`. Unhandled errors return `500 {"error":{"code":"internal","message":"Internal Server Error"}}`.

## Project layout

```
src/
  app.ts          createApp(db, config): the Express app, without listen
  server.ts       reads config, opens the database, runs migrations, creates
                  the initial administrator, listens
  config.ts       environment variables
  errors.ts       error responses, 404 and error handlers
  authentication.ts         requires a valid token or an administrator
  login-limits.ts           limits failed logins and wrong current passwords
  origin.ts                 refuses requests from other origins
  session-cookie.ts         the cookie that holds a browser's token
  employees.ts              employee data and its rules
  initial-administrator.ts  creates the first employee at startup
  passwords.ts              password hashing
  password-changes.ts       changing and resetting passwords
  products.ts               product data, its rules and the stock
  movements.ts              movement data and its rules
  quantities.ts             quantities as the database keeps them
  input.ts                  checks request bodies and queries, reads ids from paths
  sessions.ts               session tokens and lifetime
  db/client.ts    opens the database and runs migrations
  db/schema.ts    Drizzle table definitions
  routes/         route handlers
tests/            Vitest + supertest tests
drizzle/          generated SQL migrations
```
