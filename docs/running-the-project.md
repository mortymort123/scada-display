# Running the Project

## Prerequisites

- **Node.js** ≥ 20
- **pnpm** 9.12.0 — `npm install -g pnpm@9.12.0`
- **PostgreSQL** ≥ 14 running locally (or a remote instance you control)

---

## 1. Install dependencies

```bash
pnpm install
```

---

## 2. Set up PostgreSQL

Create the application database and user:

```sql
CREATE DATABASE scada_display;
CREATE USER scada_app_user WITH PASSWORD 'CHANGE_ME';
GRANT ALL PRIVILEGES ON DATABASE scada_display TO scada_app_user;
```

For Phase 5+ (process data queries), also create the read-only role:

```sql
CREATE ROLE scada_reader LOGIN PASSWORD 'CHANGE_ME';
-- grant SELECT on your process data schema as needed
```

---

## 3. Configure environment

Copy the example file and fill in the required values:

```bash
cp .env.example .env
```

Edit `.env`:

```dotenv
# Required
DATABASE_URL=postgres://scada_app_user:CHANGE_ME@localhost:5432/scada_display
NEXTAUTH_SECRET=<run: openssl rand -base64 48>
NEXTAUTH_URL=http://localhost:3000
ADMIN_PASSWORD=<at-least-12-chars>   # only consumed on first boot if users table is empty
DATA_SOURCE_SECRET=<run: openssl rand -base64 32>  # AES-256-GCM key for data source credentials

# Optional
PORT=3000
NODE_ENV=development
LOG_LEVEL=debug

# Phase 5+ — declare but leave empty for now
# PROCESS_DATABASE_URL=postgres://scada_reader:CHANGE_ME@localhost:5432/process_data
```

Generate a secret:

```bash
openssl rand -base64 48
```

---

## 4. Run database migrations

```bash
pnpm migrate
```

This applies all Drizzle migrations in `drizzle/` to the `scada_app` schema. Run this once on first setup and again after any schema changes.

To generate a new migration after editing `src/lib/db/schema.ts`:

```bash
pnpm migrate:generate
pnpm migrate
```

---

## 5. Start the development server

```bash
pnpm dev
```

The custom `server.ts` boots Next.js + Socket.io together. On first startup, if the `users` table is empty, it creates a default admin account using `ADMIN_PASSWORD`.

Open [http://localhost:3000](http://localhost:3000) and log in with:

- **Username:** `admin`
- **Password:** value of `ADMIN_PASSWORD` from `.env`

---

## 6. Run tests

Tests connect to a local PostgreSQL test database (separate from development):

```bash
# Ensure the test DB exists
psql -U scada_app_user -c "CREATE DATABASE scada_test;" scada_display

# Run the suite
pnpm test
```

The global setup in `tests/global-setup.ts` runs migrations against `scada_test` automatically before any tests execute. The default connection string is:

```
postgres://scada_app_user:scada_local_dev@localhost:5432/scada_test
```

Override it with `TEST_DATABASE_URL` in your environment.

Watch mode:

```bash
pnpm test:watch
```

Coverage report (output in `coverage/`):

```bash
pnpm test -- --coverage
```

---

## 7. Type checking and linting

```bash
pnpm typecheck   # tsc --noEmit
pnpm lint        # eslint + prettier check
pnpm format      # prettier --write
```

---

## 8. Production build and start

```bash
pnpm build       # next build + tsc (compiles server.ts → dist/server.js)
pnpm start       # node dist/server.js
```

Set `NODE_ENV=production` in `.env` before building.

### PM2 (optional process manager)

```bash
pnpm build
pm2 start ecosystem.config.cjs
pm2 logs scada-display
```

Logs are written to `logs/err.log` and `logs/out.log`.

---

## Environment variable reference

| Variable | Required | Default | Description |
|---|---|---|---|
| `DATABASE_URL` | yes | — | App metadata DB (`scada_app` schema) |
| `NEXTAUTH_SECRET` | yes | — | JWT signing key, ≥ 32 bytes |
| `NEXTAUTH_URL` | yes | — | Public base URL of the app |
| `ADMIN_PASSWORD` | first boot only | — | Bootstraps the `admin` user once |
| `PORT` | no | `3000` | HTTP listen port |
| `NODE_ENV` | no | `development` | `development` / `production` / `test` |
| `LOG_LEVEL` | no | `info` | `debug` / `info` / `warn` / `error` |
| `DATA_SOURCE_SECRET` | yes (Phase 3+) | — | Base64-encoded 32-byte AES key for encrypting data source passwords |
| `PROCESS_DATABASE_URL` | optional | — | Legacy single process DB URL; superseded by per-data-source config in Phase 3 |

---

## Common issues

**`DATABASE_URL is required` on startup** — `.env` file is missing or not loaded. Make sure it exists in the project root.

**`NEXTAUTH_SECRET must be at least 32 bytes`** — The secret is too short or blank. Use `openssl rand -base64 48` to generate one.

**Migrations fail with `permission denied`** — The `scada_app_user` needs `CREATE` privileges on the database. Re-run the `GRANT` statement from step 2.

**Test DB enum errors** — If you see `type already exists` errors, the test DB has a partial migration. Drop and recreate it: `DROP DATABASE scada_test; CREATE DATABASE scada_test;`, then re-run `pnpm test`.
