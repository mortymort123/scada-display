# Phase 1 — Project Skeleton + Auth

**Status:** Design approved 2026-05-23 — ready for implementation planning
**Roadmap:** `docs/roadmap.md` → Phase 1
**Related deep dives:** `dd05-rbac.md`, `dd17-cloud-security.md` (minimum-viable slice), `schema.md` (users/sessions/audit_log)

## Goal

A running Next.js application with login, role enforcement, and an admin who can manage users. No SCADA functionality — just the shell that every later phase plugs into.

**Concrete deliverable:** After `psql -f db/init.sql && pnpm install && pnpm migrate && pm2 start`, the team can log in. The default admin (created from `ADMIN_PASSWORD` on first boot) can create viewer and designer accounts. Middleware enforces roles on every route. A Socket.io endpoint accepts authenticated connections so Phase 3 can plug data into it without re-architecting the server.

## Scope

### In scope
- Next.js 15 (App Router) + TypeScript + Tailwind CSS, in a `src/`-rooted layout.
- Custom `server.ts` that wraps Next.js with a Node HTTP server and attaches Socket.io.
- Drizzle ORM + drizzle-kit for schema and migrations against PostgreSQL.
- `db/init.sql` for one-shot DBA setup (database, application role, schema, grants, `pgcrypto`).
- Drizzle-generated migration creating `scada_app.users`, `scada_app.sessions`, `scada_app.audit_log`, and the `user_role` ENUM (`admin | designer | viewer`).
- NextAuth v5 (Auth.js) Credentials provider with bcrypt (cost 12), JWT sessions in an httpOnly cookie (8h), `NEXTAUTH_SECRET` enforced ≥ 32 bytes at boot.
- Middleware route protection: unauthenticated → `/login`; `/admin/*` and `/api/users/*` → admin only; `*/edit` paths → designer+ only.
- Admin bootstrap on first boot (consumes `ADMIN_PASSWORD` only when the `users` table is empty; uses a Postgres advisory lock for race safety).
- Admin user-management API (`GET/POST /api/users`, `PATCH /api/users/:id`) with last-admin / self-action safety rules.
- Admin user-management UI at `/admin/users` (RSC list + small client components for create/edit).
- Login page at `/login`, top nav with sign-out, `/displays` placeholder page for Phase 2.
- `/api/health` returning DB connectivity status (200/503).
- Minimum-viable security: bcrypt, JWT cookie config (`httpOnly`, `sameSite=lax`, `secure` in prod), basic Helmet defaults (CSP, X-Frame-Options deny, noSniff), in-memory rate limiter on `/login` (10 attempts / 15 min / IP).
- Inline audit-log writes for: `login.success`, `login.failure`, `user.create`, `user.role_change`, `user.deactivate`.
- pnpm + ESLint + Prettier + Husky pre-commit (lint-staged).
- Vitest + Testcontainers integration tests; pino structured logging.
- PM2 ecosystem config for production process management.

### Explicitly out of scope (deferred to their roadmap phases)
- Diagram upload, displays, layers, tags, bindings, navigation hierarchy, publish workflow, per-display ACL (`display_access`, `user_groups`).
- Audit-log viewer UI and the generic mutation-wrapping middleware (Phase 11).
- Full DD17 hardening: rate limiting on all APIs, account lockout, session rotation, fail2ban (Phase 11/12).
- Password reset / change-my-password flows (Phase 11 — `TODO` note left in `src/app/api/users/[id]/route.ts`).
- Email verification, account self-registration.
- Read-only `scada_reader` role and process-data DB connection (Phase 5).
- Caddy / Nginx reverse proxy, Dockerfile, docker-compose (Phase 12).
- Playwright / browser E2E tests (Phase 7).
- shadcn install — only three hand-rolled primitives under `src/components/ui/`.

## Architecture

### Bring-up sequence
1. **DBA runs `db/init.sql` once** as a superuser against an existing PostgreSQL instance. Creates database, application role, schema, grants, and `pgcrypto`.
2. **`pnpm install && pnpm build`** — installs deps and produces the Next.js standalone build plus the compiled `dist/server.js`.
3. **`pnpm migrate`** — Drizzle applies committed SQL migrations.
4. **`pm2 start ecosystem.config.cjs`** — starts the compiled server. On boot it validates env vars, runs the admin bootstrap, then begins accepting requests.

Migrations are deliberately **not** run by PM2 — they're an explicit pre-step. This keeps the boot path deterministic: a failed migration never causes a thrashing restart loop, and rolling back is the operator's decision.

### Module boundaries

```
scada-display/
├── ecosystem.config.cjs        PM2 process definition
├── .env.example                Documented env vars (no real secrets)
├── package.json, pnpm-lock.yaml
├── drizzle.config.ts           Schema entry, migrations dir, scada_app default schema
├── next.config.ts, tsconfig.json, tsconfig.server.json
├── tailwind.config.ts, postcss.config.mjs
├── eslint.config.mjs, .prettierrc
├── .husky/                     pre-commit: pnpm lint-staged
├── server.ts                   Custom Next.js server + Socket.io binding
├── db/
│   ├── init.sql                One-shot DBA setup
│   └── README.md               How to run init.sql, env var conventions
├── drizzle/
│   └── 0000_initial.sql        Committed migration
├── src/
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── page.tsx                            → redirects to /displays
│   │   ├── login/page.tsx                      public
│   │   ├── displays/page.tsx                   Phase 2 placeholder
│   │   ├── admin/users/page.tsx                admin only (RSC)
│   │   ├── admin/users/_components/
│   │   │   ├── CreateUserDialog.tsx            client
│   │   │   └── UserRow.tsx                     client
│   │   └── api/
│   │       ├── auth/[...nextauth]/route.ts
│   │       ├── health/route.ts
│   │       └── users/
│   │           ├── route.ts                    GET list, POST create
│   │           └── [id]/route.ts               PATCH role | isActive
│   ├── lib/
│   │   ├── auth.config.ts                      Edge-safe NextAuth config (JWT/session callbacks, no pg)
│   │   ├── auth.ts                             Full NextAuth config (Credentials provider, Node.js-only)
│   │   ├── middleware-auth.ts                  Thin re-export of NextAuth(authConfig).auth for Edge middleware
│   │   ├── db/
│   │   │   ├── client.ts                       Drizzle client + pg Pool
│   │   │   ├── schema.ts                       users, sessions, audit_log
│   │   │   └── bootstrap.ts                    First-boot admin
│   │   ├── audit.ts                            logAudit() helper
│   │   ├── password.ts                         bcrypt wrapper
│   │   ├── rbac.ts                             Pure: role hierarchy + hasRole
│   │   └── logger.ts                           pino instance + correlation IDs
│   ├── components/
│   │   ├── AppShell.tsx                        Top nav, user badge, sign out
│   │   └── ui/                                 Button, Input, Card
│   └── middleware.ts                           NextAuth-wrapped route guard
└── tests/
    ├── global-setup.ts                         Runs migrations once in main process before test forks
    ├── setup.ts                                Per-fork env setup + TRUNCATE between tests
    ├── helpers/db.ts                           Local Postgres pool helper (TEST_DATABASE_URL)
    ├── helpers/server.ts                       Socket.io test server factory
    ├── unit/{password,rbac,env,rate-limit}.test.ts
    └── integration/{audit,auth-authorize,bootstrap,health,middleware,migrations,socket-auth,users-api}.test.ts
```

**Dependency directions (one-way):**
- `lib/db/client.ts` is a leaf — depends on nothing in this app.
- `lib/rbac.ts` is pure (no I/O). Imported by `middleware.ts` and admin API routes.
- `lib/auth.config.ts` is Edge-safe: no `pg` import, no DB calls. Contains JWT/session callbacks and base NextAuth config. Imported by `middleware-auth.ts` and `auth.ts`.
- `lib/middleware-auth.ts` re-exports `{ auth }` from `NextAuth(authConfig)` using only the Edge-safe config. Imported exclusively by `src/middleware.ts` (which runs on the Edge runtime).
- `lib/auth.ts` imports `authConfig` from `auth.config.ts` and adds the Credentials provider (requires `pg`, bcrypt). Depends on `db`, `password`, `audit`. Imported by the NextAuth route handler and `authorizeCredentials` callers.
- API routes depend only on `lib/*` — no cross-route imports.
- `server.ts` depends on Next.js + Socket.io + `next-auth/jwt`. In Phase 1 it also imports from `src/lib` (`env`, `logger`, `db/client`, `db/bootstrap`) for startup validation, structured logging, and the admin bootstrap. Its collaboration with the running Next.js app is limited to reading the session cookie via `getToken`.

> **Why the three-file split?** Next.js middleware runs on the Edge runtime, which cannot import Node.js-only modules (like `pg`). A single `auth.ts` that imports `pg` would crash at middleware startup. Splitting Edge-safe config into `auth.config.ts` and exposing it through the thin `middleware-auth.ts` re-export keeps the Edge runtime happy while `auth.ts` retains full Node.js access.

## Database

### `db/init.sql` (DBA bootstrap)
```sql
-- Run as a Postgres superuser, once.
-- Edit the role password before running, or substitute via psql -v.

CREATE DATABASE scada_display
    ENCODING 'UTF8'
    LC_COLLATE 'en_US.UTF-8'
    LC_CTYPE 'en_US.UTF-8'
    TEMPLATE template0;

\c scada_display

CREATE ROLE scada_app_user WITH LOGIN PASSWORD 'CHANGE_ME';
CREATE SCHEMA scada_app AUTHORIZATION scada_app_user;
GRANT USAGE, CREATE ON SCHEMA scada_app TO scada_app_user;
ALTER ROLE scada_app_user SET search_path = scada_app, public;

CREATE EXTENSION IF NOT EXISTS pgcrypto;
```
The future `scada_reader` role (Phase 5) is **not** created here.

### Drizzle schema (`src/lib/db/schema.ts`)
Three tables plus one ENUM, in the `scada_app` schema:

```ts
export const scadaApp = pgSchema('scada_app');

export const userRole = scadaApp.enum('user_role', ['admin', 'designer', 'viewer']);

export const users = scadaApp.table('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  username: varchar('username', { length: 100 }).unique().notNull(),
  email: varchar('email', { length: 255 }).unique().notNull(),
  passwordHash: text('password_hash').notNull(),
  displayName: varchar('display_name', { length: 255 }),
  role: userRole('role').notNull().default('viewer'),
  isActive: boolean('is_active').notNull().default(true),
  isKiosk: boolean('is_kiosk').notNull().default(false),
  preferences: jsonb('preferences').notNull().default({}),
  lastLogin: timestamp('last_login', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = scadaApp.table('sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  token: text('token').unique().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const auditLog = scadaApp.table('audit_log', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: uuid('user_id').references(() => users.id),
  action: varchar('action', { length: 50 }).notNull(),
  resourceType: varchar('resource_type', { length: 50 }).notNull(),
  resourceId: uuid('resource_id'),
  details: jsonb('details').default({}),
  ipAddress: inet('ip_address'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  byUser: index('idx_audit_log_user').on(t.userId),
  byResource: index('idx_audit_log_resource').on(t.resourceType, t.resourceId),
  byCreated: index('idx_audit_log_created').on(t.createdAt.desc()),
}));
```

The `sessions` table is created per the roadmap but **unused in Phase 1** — it's reserved for kiosk service-account tokens in Phase 13. No code reads or writes it.

### Admin bootstrap (`src/lib/db/bootstrap.ts`)
Runs once on server start, after migrations are confirmed applied. Uses a Postgres advisory lock to serialise concurrent boots:

```ts
const BOOTSTRAP_LOCK_KEY = 97123_5050n; // arbitrary; documented in source

export async function bootstrapDefaultAdmin(db: NodePgDatabase<typeof schema>) {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${BOOTSTRAP_LOCK_KEY})`);
    const [{ count }] = await tx.select({ count: sql<number>`count(*)::int` }).from(users);
    if (count > 0) return;

    const password = process.env.ADMIN_PASSWORD;
    if (!password || password.length < 12) {
      throw new Error('ADMIN_PASSWORD must be set (>=12 chars) on first boot');
    }
    const hash = await hashPassword(password);
    await tx.insert(users).values({
      username: 'admin',
      email: 'admin@local',
      passwordHash: hash,
      role: 'admin',
      displayName: 'Default Admin',
    });
  });
}
```

`ADMIN_PASSWORD` is validated **only** when bootstrap actually runs — restarts of an already-bootstrapped deployment do not require it.

## Authentication

### NextAuth v5 (`src/lib/auth.ts`)
Credentials provider, JWT session strategy, role attached to the token:

```ts
export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: 'jwt', maxAge: 8 * 60 * 60 },
  pages: { signIn: '/login' },
  providers: [Credentials({
    credentials: { username: {}, password: {} },
    async authorize(creds, req) {
      const ip = req.headers?.get('x-forwarded-for') ?? null;
      const user = await findActiveUser(creds.username);
      const ok = user && await bcrypt.compare(creds.password, user.passwordHash);
      if (!ok) {
        await logAudit({ db, userId: null, action: 'login.failure', resourceType: 'user', resourceId: null, details: { username: creds.username }, ipAddress: ip });
        return null;
      }
      await touchLastLogin(user.id);
      await logAudit({ db, userId: user.id, action: 'login.success', resourceType: 'user', resourceId: user.id, details: {}, ipAddress: ip });
      return {
        id: user.id,
        name: user.displayName ?? user.username,
        email: user.email,
        role: user.role,
      };
    },
  })],
  callbacks: {
    jwt: ({ token, user }) => {
      if (user) { token.role = (user as any).role; token.uid = user.id; }
      return token;
    },
    session: ({ session, token }) => {
      session.user.id = token.uid;
      session.user.role = token.role;
      return session;
    },
  },
});
```

**Cookie:** `httpOnly`, `sameSite: 'lax'`, `secure` in production (env-gated so localhost dev works). `NEXTAUTH_SECRET` is validated at startup — the server refuses to boot if it's shorter than 32 bytes.

**Login disclosure rules:** wrong username and wrong password both return `null` from `authorize()`, producing the same "Invalid credentials" message. Username existence is never disclosed.

**Rate limiting:** an in-memory sliding-window limiter wraps the credentials authorize path: 10 attempts per IP per 15 minutes. On exceedance, `authorize()` returns `null` without touching the DB. Acceptable for Phase 1 (single-instance deployment); replaced by a shared store when horizontal scaling is needed.

### Middleware (`src/middleware.ts`)
One file enforces three rules from DD05:
1. Unauthenticated → redirect to `/login?next=<path>` (skip `/login`, `/api/auth/*`, `/api/health`).
2. `/admin/*` and `/api/users/*` → admin only (`403` for API JSON; redirect to `/displays` for pages).
3. `*/edit` paths → designer+ only (redirect to the non-`/edit` path).

Role checks go through the pure helper:

```ts
// src/lib/rbac.ts
const RANK = { viewer: 1, designer: 2, admin: 3 } as const;
export type Role = keyof typeof RANK;
export const hasRole = (have: Role, need: Role) => RANK[have] >= RANK[need];
```

The `next` query parameter passed to `/login` is validated to be a relative path; absolute URLs (`//evil.com`, `https://...`) are stripped to prevent open-redirect abuse.

## Admin user management

### `/api/users` API contract

| Method | Path | Body | Behaviour |
|---|---|---|---|
| `GET` | `/api/users` | — | Returns `{ id, username, email, displayName, role, isActive, lastLogin, createdAt }[]` sorted by `createdAt DESC`. |
| `POST` | `/api/users` | `{ username, email, password, role, displayName? }` | Validates: username `^[a-z0-9._-]{3,100}$`, email shape, password length ≥ 8 (per DD05), role ∈ `{viewer, designer, admin}`. Hashes with bcrypt (cost 12). On unique conflict → `409`. Audit: `user.create`, details `{ id, username, role }` (never the hash). |
| `PATCH` | `/api/users/:id` | `{ role? } \| { isActive? }` | Exactly one field per request. Safety rules below. Audit: `user.role_change` or `user.deactivate` with `{ before, after }`. |

All routes are admin-only (enforced in middleware).

### Safety rules in `PATCH`
- Refuse self-deactivation → `400 "cannot deactivate your own account"`.
- Refuse self role change → `400 "cannot change your own role"` (avoids accidentally losing admin).
- Refuse demoting or deactivating the **last active admin** → `409 "would remove the last admin"`. Counted inside the same transaction that holds a row lock on the target user.

### `/admin/users` UI
- `app/admin/users/page.tsx` — React Server Component. Queries the user list directly via `db` (no fetch round-trip), renders a table.
- `_components/CreateUserDialog.tsx` — client component. Form (username, email, password, role, displayName), submits via `fetch('/api/users', ...)`, refreshes the page with `router.refresh()` on success, surfaces 409/400 errors inline.
- `_components/UserRow.tsx` — client component. Role `<select>` and an Active/Inactive toggle that call `PATCH /api/users/:id` and `router.refresh()`.

Style: Tailwind only. Three tiny primitives (`Button`, `Input`, `Card`) live under `src/components/ui/` for later reuse.

### `/login` page
Server component shell + client form. Calls `signIn('credentials', { username, password, redirect: false })`, displays the generic "Invalid credentials" message on failure, then `router.push(validatedNext ?? '/displays')` on success.

### Top nav (`src/components/AppShell.tsx`)
Wraps every authenticated page: app title, current user (`session.user.name` + role badge), sign-out button. Admin link visible only for admins.

## WebSocket scaffold

### `server.ts`
Minimal but production-shaped so Phase 3 doesn't have to redo it:

```ts
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import next from 'next';
import { Server } from 'socket.io';
import { getToken } from 'next-auth/jwt';
import { loadEnv, env } from './src/lib/env';
import { logger, withCorrelationId } from './src/lib/logger';
import { getDb } from './src/lib/db/client';
import { bootstrapDefaultAdmin } from './src/lib/db/bootstrap';

async function main() {
  loadEnv();
  const e = env();
  await bootstrapDefaultAdmin(getDb());
  const app = next({ dev: e.NODE_ENV !== 'production' });
  await app.prepare();
  const handle = app.getRequestHandler();
  const http = createServer((req, res) => {
    const incoming = req.headers['x-correlation-id'];
    const cid = (Array.isArray(incoming) ? incoming[0] : incoming) ?? randomUUID();
    res.setHeader('x-correlation-id', cid);
    withCorrelationId(cid, () => handle(req, res));
  });
  const io = new Server(http, { path: '/api/realtime', cors: { origin: false } });
  io.use(async (socket, nextFn) => {
    const cookieHeader = socket.handshake.headers.cookie ?? '';
    const token = await getToken({
      req: { headers: { cookie: cookieHeader } } as unknown as Request,
      secret: e.NEXTAUTH_SECRET,
    });
    if (!token?.uid) return nextFn(new Error('unauthorized'));
    (socket.data as { userId?: string; role?: string }).userId = token.uid as string;
    (socket.data as { userId?: string; role?: string }).role = token.role as string;
    nextFn();
  });
  io.on('connection', (socket) => {
    logger.debug({ sid: socket.id }, 'socket connected');
    socket.on('disconnect', () => logger.debug({ sid: socket.id }, 'socket disconnected'));
  });
  http.listen(e.PORT, () => logger.info({ port: e.PORT }, 'scada-display listening'));
}
main().catch((err) => { logger.error({ err }, 'startup failed'); process.exit(1); });
```

Phase 1 ships **no client-side socket hook** — there's nothing to subscribe to. The integration test below proves the handshake works.

## Operational endpoints

### `/api/health`
Public (skipped by middleware):

```ts
export async function GET() {
  const start = Date.now();
  try {
    await db.execute(sql`SELECT 1`);
    return Response.json({
      status: 'ok',
      db: 'ok',
      latencyMs: Date.now() - start,
      uptimeSec: Math.floor(process.uptime()),
    });
  } catch {
    return Response.json({ status: 'error', db: 'error', error: 'db_unreachable' }, { status: 503 });
  }
}
```

No `PROCESS_DATABASE_URL` check yet — out of scope.

## Environment variables (`.env.example`)

```bash
# === Required ===
DATABASE_URL=postgres://scada_app_user:CHANGE_ME@localhost:5432/scada_display
NEXTAUTH_SECRET=                  # >=32 random bytes; generate: openssl rand -base64 48
NEXTAUTH_URL=http://localhost:3000
ADMIN_PASSWORD=                   # >=12 chars; only consumed on first boot (empty users table)

# === Optional ===
PORT=3000
NODE_ENV=production
LOG_LEVEL=info                    # debug | info | warn | error

# === Phase 5+ (declared but unused now) ===
# PROCESS_DATABASE_URL=postgres://scada_reader:...@localhost:5432/process_data
```

Startup validates `DATABASE_URL`, `NEXTAUTH_SECRET` length, and `NEXTAUTH_URL` shape. Missing or invalid values cause non-zero exit; PM2 surfaces the reason in `logs/err.log` and stops restarting after the configured `min_uptime`/`max_restarts` window. `ADMIN_PASSWORD` is validated only when the bootstrap path actually runs.

## PM2 configuration (`ecosystem.config.cjs`)

```js
module.exports = {
  apps: [{
    name: 'scada-display',
    script: './dist/server.js',
    instances: 1,
    exec_mode: 'fork',
    env: { NODE_ENV: 'production' },
    max_memory_restart: '512M',
    error_file: './logs/err.log',
    out_file: './logs/out.log',
    merge_logs: true,
    time: true,
  }],
};
```

## `package.json` scripts

```json
{
  "scripts": {
    "dev": "tsx --env-file=.env server.ts",
    "build": "next build && tsc -p tsconfig.server.json",
    "start": "node dist/server.js",
    "migrate": "drizzle-kit migrate",
    "migrate:generate": "drizzle-kit generate",
    "test": "vitest run",
    "test:watch": "vitest",
    "lint": "eslint . && prettier --check .",
    "format": "prettier --write .",
    "typecheck": "tsc --noEmit"
  }
}
```

A second tsconfig (`tsconfig.server.json`) compiles `server.ts` and its server-only imports to `dist/`; Next.js builds the rest of `src/` separately. PM2 runs the compiled `dist/server.js`.

## Workflows

### First-time dev setup
```bash
psql -U postgres -f db/init.sql        # one-time, edit the password inline
cp .env.example .env                   # fill in NEXTAUTH_SECRET, ADMIN_PASSWORD, DB password
pnpm install
pnpm migrate
pnpm dev                               # localhost:3000, log in as admin
```

### Production deploy
```bash
git pull
pnpm install --frozen-lockfile
pnpm build
pnpm migrate                           # explicit, not run by PM2
pm2 startOrReload ecosystem.config.cjs
```

## Error handling matrix

| Failure | Where caught | Behaviour |
|---|---|---|
| DB unreachable at boot | `db/client.ts` (lazy connect) | First query fails; `/api/health` returns 503; login returns generic "Invalid credentials". Process keeps running so health checks can recover. |
| DB unreachable mid-session | API route try/catch | Route returns 500 with `{ error: "internal" }`; logger records `{ correlationId, path, errCode }`. |
| Migration pending | `pnpm migrate` exits non-zero | Operator sees the error before `pm2 startOrReload`; app never boots half-migrated because migrations are a pre-step. |
| Missing `ADMIN_PASSWORD` on first boot | `bootstrap.ts` | Throws → process exits → PM2 logs + holds. Operator sets the env var and restarts. |
| Missing or short `NEXTAUTH_SECRET` | Startup validator | Throws → exit. |
| Bcrypt comparison error | `authorize()` | Treated as failed login (returns `null`); logs error at `warn`. |
| Socket.io handshake without valid cookie | `io.use` middleware | `nextFn(new Error('unauthorized'))` → client receives connection error. |
| Unhandled rejection / uncaught exception | `process.on('unhandledRejection'/'uncaughtException')` | Log structured error and exit; PM2 restarts. |

## Logging

- `pino` (structured JSON) writing to stdout/stderr, captured by PM2 into `logs/{out,err}.log`.
- Correlation ID per request via a small middleware that sets `x-correlation-id` (incoming header preserved, otherwise UUID); included on every log line and echoed in error responses.
- Levels: `debug` for query traces (off in prod), `info` for auth events + lifecycle, `warn` for recoverable issues, `error` for failures.

## Testing strategy

### What gets tested
- `lib/password.ts` — hash & compare round-trip (unit, no DB).
- `lib/rbac.ts` — `hasRole` matrix (unit, pure).
- `lib/auth.ts` — `authorize()` against local Postgres: valid user, wrong password, inactive user, unknown user. Asserts `login.success` / `login.failure` audit rows.
- `lib/db/bootstrap.ts` — runs against local Postgres: missing `ADMIN_PASSWORD` throws; idempotent on re-run; race-safe (two concurrent calls produce one admin).
- `/api/users` — full CRUD coverage + the three safety rules + 409 on duplicate username.
- `/api/health` — 200 healthy, 503 when DB pool paused.
- `server.ts` Socket.io — authenticated connect succeeds, unauthenticated fails.

### What is intentionally not tested
- UI components — three small forms; API tests already exercise validation; Playwright deferred until Phase 7's detail panels make E2E worthwhile.
- Drizzle's own migration runner — trust it.
- NextAuth internals — only the `authorize()` function we own.

### Test infrastructure
Tests connect to a pre-existing local Postgres instance via `TEST_DATABASE_URL` (default: `postgres://scada_app_user:scada_local_dev@localhost:5432/scada_test`). A `tests/global-setup.ts` file runs once in the Vitest main process (before any fork) to apply Drizzle migrations — this prevents concurrent-migration races on PostgreSQL ENUM types that have no `IF NOT EXISTS` guard. Each test suite runs in a single fork (`singleFork: true`). Tables are cleaned between tests via `TRUNCATE TABLE scada_app.audit_log, scada_app.sessions, scada_app.users RESTART IDENTITY CASCADE` in an `afterEach` hook. Target wall-clock: full suite under 60s on a dev laptop.

## Acceptance checklist

A reviewer can verify Phase 1 is "done" by:

1. Fresh Postgres → `psql -f db/init.sql` runs cleanly.
2. `pnpm install && pnpm migrate` produces `users`, `sessions`, `audit_log` in `scada_app`.
3. `pm2 start ecosystem.config.cjs` brings the app up; logs show "bootstrap created default admin".
4. `curl /api/health` returns 200 `{ status: "ok", db: "ok", ... }`.
5. Browser flow: `/login` → admin creds → land on `/displays` placeholder; nav shows "Admin"; `/admin/users` lists one user.
6. Create a designer user; sign out; log in as them; `/admin/users` returns 403; nav does not show "Admin".
7. Create a viewer; sign in as them; `/admin/users` returns 403.
8. Middleware `*/edit` rule is verified by `curl -I` with each role's session cookie against `/displays/x/edit` (this path 404s in Phase 1 because the route doesn't exist yet — expected). Viewers receive a `302` to `/displays/x` before the 404; designers and admins fall through to the 404 directly. Also covered by a unit test on the middleware module.
9. Try to deactivate the default admin → 409.
10. `pnpm test` is green; `pnpm lint` is clean; `pnpm typecheck` passes.
11. SQL query against `audit_log` shows entries for `user.create` and `login.success`.

## Open items left for later phases (tracked here so they aren't lost)

- Phase 5 will add the `scada_reader` role and `PROCESS_DATABASE_URL` connection pool.
- Phase 11 will replace inline audit calls with a generic mutation-wrapping middleware and add the audit-log viewer UI.
- Phase 11/12 will add account lockout, session rotation, full rate limiting, and Helmet's stricter directives.
- Phase 12 will add a Dockerfile if containerised deployment is wanted alongside PM2.
- Phase 13 will start using the `sessions` table for kiosk service-account tokens.
- Password reset / change-my-password is a `TODO` comment in `src/app/api/users/[id]/route.ts` and ships in Phase 11.
