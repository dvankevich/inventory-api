# Opaque tokens with server-side sessions

Employees authenticate with a random opaque token, and all session data lives in the database, which stores only the SHA-256 hash of the token. We chose this over self-contained tokens (JWT) because deactivating an employee or resetting their password must cut off access immediately, and a leaked database must not yield working sessions. The price is a database lookup on every authenticated request, which is cheap here: a single API process with a local SQLite file.
