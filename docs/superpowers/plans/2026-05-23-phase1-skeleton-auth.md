# Phase 1 — Project Skeleton + Auth Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stand up the Next.js application shell with NextAuth credentials login, role-enforced middleware, admin user management, a Socket.io scaffold, and operational endpoints — exactly as specified in `docs/superpowers/specs/2026-05-23-phase1-skeleton-auth-design.md`.

**Architecture:** Next.js 15 App Router (TypeScript, Tailwind, `src/` layout) wrapped by a custom `server.ts` that attaches Socket.io. Drizzle ORM against `scada_app` schema in PostgreSQL, bootstrap admin via Postgres advisory lock, JWT-session auth via NextAuth v5 with a three-file auth split (`auth.config.ts` Edge-safe + `auth.ts` Node.js full + `middleware-auth.ts` thin re-export). PM2 runs the compiled server in production; migrations are an explicit `pnpm migrate` step. Tests use Vitest with a pre-existing local Postgres (`TEST_DATABASE_URL`), migrations applied once via `global-setup.ts`, tables truncated between tests.

**Tech Stack:** Node.js 20+, pnpm, TypeScript 5, Next.js 15 (App Router), Tailwind CSS 3, Drizzle ORM + drizzle-kit, `node-postgres` (`pg`), NextAuth v5 (`next-auth@beta`), `bcryptjs`, Socket.io, `pino`, Vitest, ESLint + Prettier + Husky + lint-staged, PM2.

**Domain context:** This is Phase 1 of a 13-phase SCADA Display Builder. Future phases add diagrams, tags, real-time data, audit-log UI, etc. — none of that exists yet. The goal of Phase 1 is *only* the shell that future phases plug into. Resist the temptation to scaffold anything beyond what the spec lists.

---

## File map (created by this plan)

```
scada-display/
├── ecosystem.config.cjs                                                  Task 24
├── .env.example                                                          Task 24
├── package.json, pnpm-lock.yaml                                          Task 1
├── drizzle.config.ts                                                     Task 4
├── next.config.ts                                                        Task 1
├── tsconfig.json, tsconfig.server.json                                   Task 1, 23
├── tailwind.config.ts, postcss.config.mjs                                Task 1
├── eslint.config.mjs, .prettierrc, .prettierignore                       Task 1
├── .husky/pre-commit                                                     Task 1
├── vitest.config.ts                                                      Task 2
├── server.ts                                                             Task 22
├── db/
│   ├── init.sql                                                          Task 3
│   └── README.md                                                         Task 3
├── drizzle/0000_initial.sql                                              Task 4 (generated)
├── src/
│   ├── app/
│   │   ├── layout.tsx                                                    Task 20
│   │   ├── page.tsx                                                      Task 20
│   │   ├── login/page.tsx                                                Task 19
│   │   ├── displays/page.tsx                                             Task 20
│   │   ├── admin/users/page.tsx                                          Task 21
│   │   ├── admin/users/_components/CreateUserDialog.tsx                  Task 21
│   │   ├── admin/users/_components/UserRow.tsx                           Task 21
│   │   └── api/
│   │       ├── auth/[...nextauth]/route.ts                               Task 13
│   │       ├── health/route.ts                                           Task 16
│   │       └── users/
│   │           ├── route.ts                                              Task 17
│   │           └── [id]/route.ts                                         Task 18
│   ├── lib/
│   │   ├── env.ts                                                        Task 6
│   │   ├── password.ts                                                   Task 7
│   │   ├── rbac.ts                                                       Task 8
│   │   ├── logger.ts                                                     Task 9
│   │   ├── audit.ts                                                      Task 10
│   │   ├── rate-limit.ts                                                 Task 14
│   │   ├── admin-guards.ts                                               Task 18
│   │   ├── auth.config.ts                                                Task 12 (Edge-safe)
│   │   ├── auth.ts                                                       Task 12 (Node.js full)
│   │   ├── middleware-auth.ts                                            Task 15 (Edge re-export)
│   │   └── db/
│   │       ├── client.ts                                                 Task 5
│   │       ├── schema.ts                                                 Task 4
│   │       └── bootstrap.ts                                              Task 11
│   ├── components/
│   │   ├── AppShell.tsx                                                  Task 20
│   │   └── ui/
│   │       ├── Button.tsx                                                Task 21
│   │       ├── Input.tsx                                                 Task 21
│   │       └── Card.tsx                                                  Task 21
│   ├── types/next-auth.d.ts                                              Task 12
│   └── middleware.ts                                                     Task 15
└── tests/
    ├── global-setup.ts                                                   Task 2 (migrations, runs once)
    ├── setup.ts                                                          Task 2
    ├── helpers/db.ts                                                     Task 2
    ├── helpers/server.ts                                                 Task 22
    ├── unit/{password,rbac,env,rate-limit}.test.ts                       Tasks 6-8, 14
    └── integration/
        ├── migrations.test.ts                                            Task 5
        ├── audit.test.ts                                                 Task 10
        ├── bootstrap.test.ts                                             Task 11
        ├── auth-authorize.test.ts                                        Task 12
        ├── middleware.test.ts                                            Task 15
        ├── health.test.ts                                                Task 16
        ├── users-api.test.ts                                             Tasks 17-18
        └── socket-auth.test.ts                                           Task 22
```

---

## Task 1: Initialize project (Next.js 15, TypeScript, Tailwind, ESLint, Prettier, Husky)

**Context:** Bootstrap the repo into a working Next.js 15 project with all tooling configured. No app logic yet — just the shell that `pnpm dev` will load.

**Files:**
- Create: `package.json`, `pnpm-lock.yaml` (generated), `tsconfig.json`, `next.config.ts`, `tailwind.config.ts`, `postcss.config.mjs`, `eslint.config.mjs`, `.prettierrc`, `.prettierignore`, `.husky/pre-commit`, `src/app/globals.css`
- Modify: `.gitignore`

- [ ] **Step 1: Confirm pnpm and Node versions**

Run: `node --version && pnpm --version`
Expected: Node ≥ 20.x, pnpm ≥ 9.x. If pnpm missing: `corepack enable && corepack prepare pnpm@latest --activate`.

- [ ] **Step 2: Create `package.json`**

```json
{
  "name": "scada-display",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "engines": { "node": ">=20" },
  "packageManager": "pnpm@9.12.0",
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
    "typecheck": "tsc --noEmit",
    "prepare": "husky"
  },
  "dependencies": {
    "next": "15.0.3",
    "react": "19.0.0-rc-66855b96-20241106",
    "react-dom": "19.0.0-rc-66855b96-20241106",
    "next-auth": "5.0.0-beta.25",
    "@auth/core": "0.37.4",
    "bcryptjs": "2.4.3",
    "drizzle-orm": "0.36.4",
    "pg": "8.13.1",
    "socket.io": "4.8.1",
    "cookie": "1.0.2",
    "pino": "9.5.0",
    "zod": "3.23.8"
  },
  "devDependencies": {
    "@types/bcryptjs": "2.4.6",
    "@types/cookie": "0.6.0",
    "@types/node": "22.9.0",
    "@types/pg": "8.11.10",
    "@types/react": "19.0.1",
    "@types/react-dom": "19.0.1",
    "autoprefixer": "10.4.20",
    "drizzle-kit": "0.28.1",
    "eslint": "9.15.0",
    "eslint-config-next": "15.0.3",
    "husky": "9.1.7",
    "lint-staged": "15.2.10",
    "pino-pretty": "13.0.0",
    "postcss": "8.4.49",
    "prettier": "3.3.3",
    "socket.io-client": "4.8.1",
    "tailwindcss": "3.4.14",
    "tsx": "4.19.2",
    "typescript": "5.6.3",
    "vitest": "2.1.5",
    "@vitest/coverage-v8": "2.1.5"
  },
  "lint-staged": {
    "*.{ts,tsx,js,mjs,cjs}": ["eslint --fix", "prettier --write"],
    "*.{json,md,yml,yaml,css}": ["prettier --write"]
  }
}
```

- [ ] **Step 3: Create `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["dom", "dom.iterable", "esnext"],
    "module": "esnext",
    "moduleResolution": "bundler",
    "jsx": "preserve",
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "incremental": true,
    "allowJs": false,
    "plugins": [{ "name": "next" }],
    "paths": { "@/*": ["./src/*"] }
  },
  "include": ["src/**/*", "tests/**/*", "next-env.d.ts", "vitest.config.ts"],
  "exclude": ["node_modules", "dist", ".next"]
}
```

- [ ] **Step 4: Create `next.config.ts` with security headers**

```ts
import type { NextConfig } from 'next';

const isProd = process.env.NODE_ENV === 'production';

const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "connect-src 'self' ws: wss:",
      "font-src 'self' data:",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
  },
];

const config: NextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default config;
```

- [ ] **Step 5: Create Tailwind & PostCSS configs**

`tailwind.config.ts`:
```ts
import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: { extend: {} },
  plugins: [],
};

export default config;
```

`postcss.config.mjs`:
```js
export default {
  plugins: { tailwindcss: {}, autoprefixer: {} },
};
```

`src/app/globals.css`:
```css
@tailwind base;
@tailwind components;
@tailwind utilities;
```

- [ ] **Step 6: Create ESLint flat config**

`eslint.config.mjs`:
```js
import next from 'eslint-config-next';

export default [
  { ignores: ['.next/**', 'dist/**', 'node_modules/**', 'drizzle/**'] },
  ...next(),
];
```

- [ ] **Step 7: Create Prettier configs**

`.prettierrc`:
```json
{
  "semi": true,
  "singleQuote": true,
  "trailingComma": "all",
  "printWidth": 100,
  "arrowParens": "always"
}
```

`.prettierignore`:
```
.next
dist
node_modules
pnpm-lock.yaml
drizzle/*.sql
logs
```

- [ ] **Step 8: Append to `.gitignore`**

Append these lines (if not already present):
```
/dist
/logs
/coverage
/.next
next-env.d.ts
.tsbuildinfo
```

- [ ] **Step 9: Install dependencies**

Run: `pnpm install`
Expected: `pnpm-lock.yaml` is created. Husky should run via `prepare` and create `.husky/`.

- [ ] **Step 10: Configure Husky pre-commit hook**

Run: `pnpm exec husky init`
Then overwrite `.husky/pre-commit` with:
```bash
pnpm exec lint-staged
```

- [ ] **Step 11: Verify scaffold builds**

Run: `pnpm typecheck`
Expected: no errors (the app has no source files yet beyond config, but the TS project should still compile cleanly).

- [ ] **Step 12: Commit**

```bash
git add package.json pnpm-lock.yaml tsconfig.json next.config.ts \
  tailwind.config.ts postcss.config.mjs eslint.config.mjs \
  .prettierrc .prettierignore .gitignore .husky/pre-commit \
  src/app/globals.css
git commit -m "Initialize Next.js 15 project with TS, Tailwind, ESLint, Prettier, Husky"
```

---

## Task 2: Set up Vitest infrastructure

**Context:** Tests hit a pre-existing local Postgres via `TEST_DATABASE_URL` (default: `postgres://scada_app_user:scada_local_dev@localhost:5432/scada_test`). Drizzle migrations run once in the Vitest main process (before forks) via `global-setup.ts` — this prevents concurrent-migration races on PostgreSQL ENUM types which have no `CREATE TYPE IF NOT EXISTS` guard. All forks share the same DB; tables are truncated between tests.

**Files:**
- Create: `vitest.config.ts`, `tests/global-setup.ts`, `tests/setup.ts`, `tests/helpers/db.ts`

- [ ] **Step 1: Create `vitest.config.ts`**

```ts
import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    globals: false,
    environment: 'node',
    globalSetup: ['./tests/global-setup.ts'],
    setupFiles: ['./tests/setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
    coverage: { provider: 'v8', reporter: ['text', 'html'], include: ['src/**'] },
  },
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
});
```

- [ ] **Step 2: Create `tests/global-setup.ts`** — runs once in main process, applies migrations

```ts
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import path from 'node:path';

export const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  'postgres://scada_app_user:scada_local_dev@localhost:5432/scada_test';

const migrationsFolder = path.resolve(process.cwd(), 'drizzle');

export async function setup() {
  const pool = new Pool({ connectionString: TEST_DB_URL });
  await pool.query('CREATE SCHEMA IF NOT EXISTS scada_app');
  const db = drizzle(pool);
  await migrate(db, { migrationsFolder });
  await pool.end();
}
```

- [ ] **Step 3: Create `tests/helpers/db.ts`** — pool helper connecting to local Postgres

```ts
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from '@/lib/db/schema';

export const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  'postgres://scada_app_user:scada_local_dev@localhost:5432/scada_test';

let pool: Pool | null = null;
let db: NodePgDatabase<typeof schema> | null = null;

export async function startTestDb() {
  if (pool) return { pool, db: db! };
  process.env.DATABASE_URL = TEST_DB_URL;
  pool = new Pool({ connectionString: TEST_DB_URL });
  db = drizzle(pool, { schema });
  return { pool, db };
}

export async function stopTestDb() {
  const mod = await import('@/lib/db/client');
  await mod.closeDb();
  if (pool) { await pool.end(); pool = null; db = null; }
  delete process.env.DATABASE_URL;
}

export async function truncateAll(pool: Pool) {
  await pool.query(`
    TRUNCATE TABLE scada_app.audit_log,
                   scada_app.sessions,
                   scada_app.users
    RESTART IDENTITY CASCADE
  `);
}
```

- [ ] **Step 4: Create `tests/setup.ts`** — sets test env vars + truncates between tests

```ts
import { afterAll, beforeAll, afterEach } from 'vitest';
import { startTestDb, stopTestDb, truncateAll } from './helpers/db';

// These MUST be set before any production module loads — `lib/logger.ts` calls
// `env()` at module-load time which validates them.
process.env.DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgres://scada_app_user:scada_local_dev@localhost:5432/scada_test';
process.env.NEXTAUTH_SECRET = process.env.NEXTAUTH_SECRET ?? 'a'.repeat(48);
process.env.NEXTAUTH_URL = process.env.NEXTAUTH_URL ?? 'http://localhost:3000';
process.env.LOG_LEVEL = process.env.LOG_LEVEL ?? 'error';

beforeAll(async () => {
  const { pool } = await startTestDb();
  await truncateAll(pool);
});

afterEach(async () => {
  try {
    const { pool } = await startTestDb();
    await truncateAll(pool);
  } catch {
    // pool was stopped locally; next beforeAll will restart it
  }
});

afterAll(async () => {
  await stopTestDb();
});
```

- [ ] **Step 5: Add a smoke test to confirm the harness works**

`tests/integration/migrations.test.ts` — placeholder; we will flesh it out in Task 5 once the schema and migration exist. For now create:

```ts
import { describe, it, expect } from 'vitest';

describe('test harness', () => {
  it('compiles', () => {
    expect(1 + 1).toBe(2);
  });
});
```

- [ ] **Step 6: Commit**

```bash
git add vitest.config.ts tests/global-setup.ts tests/setup.ts tests/helpers/db.ts tests/integration/migrations.test.ts
git commit -m "Add Vitest infrastructure (local Postgres, global-setup migrations)"
```

---

## Task 3: Create `db/init.sql` and `db/README.md`

**Context:** The DBA runs `init.sql` once as a Postgres superuser. It creates the database, the application role, the `scada_app` schema, and `pgcrypto`. The app never creates databases at runtime.

**Files:**
- Create: `db/init.sql`, `db/README.md`

- [ ] **Step 1: Write `db/init.sql`**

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

- [ ] **Step 2: Write `db/README.md`**

```markdown
# Database setup

The application connects as `scada_app_user` to the `scada_display` database
and uses the `scada_app` schema for all of its tables.

## First-time setup (Phase 1)

As a Postgres superuser, run:

    psql -U postgres -f db/init.sql

Before running, either:

- Edit the literal `CHANGE_ME` password in `init.sql`, **or**
- Replace it with a variable substitution:

      psql -U postgres -v app_password="'strong-password'" -f db/init.sql
      -- and change the SQL to: CREATE ROLE scada_app_user WITH LOGIN PASSWORD :app_password;

After the script completes:

1. Put the same password into `.env` as `DATABASE_URL=postgres://scada_app_user:<password>@host:5432/scada_display`
2. Run `pnpm migrate` to create the tables.
3. Set `ADMIN_PASSWORD` in `.env` (>= 12 chars) for first boot.
4. Start the app: `pnpm dev` (development) or `pm2 start ecosystem.config.cjs` (production).

## What this does *not* create

- The `scada_reader` read-only role used by the process-data queries arrives in Phase 5.
- The process-data database (`PROCESS_DATABASE_URL`) is a separate Postgres
  database that you point the app at when Phase 5 ships. Not needed in Phase 1.
```

- [ ] **Step 3: Commit**

```bash
git add db/init.sql db/README.md
git commit -m "Add db/init.sql for DBA bootstrap and README"
```

---

## Task 4: Define Drizzle schema and generate the initial migration

**Context:** Drizzle's `schema.ts` is the source of truth for the database; `drizzle-kit generate` emits a SQL migration that we commit. The schema for Phase 1 is exactly three tables plus the `user_role` ENUM, in the `scada_app` schema.

**Files:**
- Create: `drizzle.config.ts`, `src/lib/db/schema.ts`, `drizzle/0000_initial.sql` (generated), `drizzle/meta/_journal.json` (generated)

- [ ] **Step 1: Write `drizzle.config.ts`**

```ts
import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './src/lib/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['scada_app'],
  dbCredentials: {
    url: process.env.DATABASE_URL ?? 'postgres://scada_app_user:CHANGE_ME@localhost:5432/scada_display',
  },
  verbose: true,
  strict: true,
});
```

- [ ] **Step 2: Write `src/lib/db/schema.ts`**

```ts
import {
  pgSchema,
  pgEnum,
  uuid,
  varchar,
  text,
  boolean,
  timestamp,
  jsonb,
  bigserial,
  inet,
  index,
} from 'drizzle-orm/pg-core';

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

export const auditLog = scadaApp.table(
  'audit_log',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: uuid('user_id').references(() => users.id),
    action: varchar('action', { length: 50 }).notNull(),
    resourceType: varchar('resource_type', { length: 50 }).notNull(),
    resourceId: uuid('resource_id'),
    details: jsonb('details').default({}),
    ipAddress: inet('ip_address'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    byUser: index('idx_audit_log_user').on(t.userId),
    byResource: index('idx_audit_log_resource').on(t.resourceType, t.resourceId),
    byCreated: index('idx_audit_log_created').on(t.createdAt.desc()),
  }),
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type AuditLog = typeof auditLog.$inferSelect;
```

- [ ] **Step 3: Generate the initial migration**

Run: `pnpm migrate:generate`
Expected: a `drizzle/0000_*.sql` file (likely named `0000_initial.sql` or similar Drizzle-generated name) plus `drizzle/meta/_journal.json`. If the generated name is not `0000_initial.sql`, rename it to that (and update `_journal.json` accordingly).

- [ ] **Step 4: Inspect the generated SQL**

Open `drizzle/0000_initial.sql`. It must contain (in some order):
- `CREATE SCHEMA "scada_app"` (may be present)
- `CREATE TYPE "scada_app"."user_role" AS ENUM ('admin', 'designer', 'viewer')`
- `CREATE TABLE "scada_app"."users" (...)`
- `CREATE TABLE "scada_app"."sessions" (...)`
- `CREATE TABLE "scada_app"."audit_log" (...)`
- Three indexes on `audit_log`
- Foreign keys: `sessions.user_id -> users.id`, `audit_log.user_id -> users.id`

If anything is missing or wrong, fix `schema.ts` and re-run `pnpm migrate:generate`.

- [ ] **Step 5: Commit**

```bash
git add drizzle.config.ts src/lib/db/schema.ts drizzle/
git commit -m "Add Drizzle schema and initial migration"
```

---

## Task 5: Implement Drizzle client and a migration smoke test

**Context:** Everything that touches the DB goes through one shared Drizzle client built on a `pg.Pool`. The smoke test exercises the local Postgres + the freshly-generated migration end-to-end.

**Files:**
- Create: `src/lib/db/client.ts`
- Modify: `tests/integration/migrations.test.ts`

- [ ] **Step 1: Write the failing test**

Replace `tests/integration/migrations.test.ts` with:

```ts
import { describe, it, expect } from 'vitest';
import { startTestDb } from '../helpers/db';

describe('initial migration', () => {
  it('creates users, sessions, audit_log tables in scada_app', async () => {
    const { pool } = await startTestDb();
    const { rows } = await pool.query<{ table_name: string }>(`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'scada_app'
      ORDER BY table_name
    `);
    const names = rows.map((r) => r.table_name);
    expect(names).toEqual(['audit_log', 'sessions', 'users']);
  });

  it('creates user_role enum', async () => {
    const { pool } = await startTestDb();
    const { rows } = await pool.query<{ enumlabel: string }>(`
      SELECT enumlabel FROM pg_enum e
      JOIN pg_type t ON e.enumtypid = t.oid
      JOIN pg_namespace n ON t.typnamespace = n.oid
      WHERE n.nspname = 'scada_app' AND t.typname = 'user_role'
      ORDER BY enumsortorder
    `);
    expect(rows.map((r) => r.enumlabel)).toEqual(['admin', 'designer', 'viewer']);
  });
});
```

- [ ] **Step 2: Run the test to confirm it works (or surface real issues)**

Run: `pnpm test tests/integration/migrations.test.ts`
Expected: PASS. If it fails because of schema mismatches, fix `schema.ts` + regenerate the migration.

- [ ] **Step 3: Write `src/lib/db/client.ts`**

```ts
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

let _pool: Pool | null = null;
let _db: NodePgDatabase<typeof schema> | null = null;

export function getPool(): Pool {
  if (_pool) return _pool;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  _pool = new Pool({ connectionString: url });
  return _pool;
}

export function getDb(): NodePgDatabase<typeof schema> {
  if (_db) return _db;
  _db = drizzle(getPool(), { schema });
  return _db;
}

export async function closeDb(): Promise<void> {
  if (_pool) {
    await _pool.end();
    _pool = null;
    _db = null;
  }
}
```

- [ ] **Step 4: Re-run the tests**

Run: `pnpm test tests/integration/migrations.test.ts`
Expected: still PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/db/client.ts tests/integration/migrations.test.ts
git commit -m "Add Drizzle client and migration smoke tests"
```

---

## Task 6: Implement `lib/env.ts` (startup env validation)

**Context:** The server refuses to boot with invalid env. Wraps `process.env` in a Zod schema so the rest of the app can `import { env } from '@/lib/env'` and get typed, validated values.

**Files:**
- Create: `src/lib/env.ts`, `tests/unit/env.test.ts`

- [ ] **Step 1: Write the failing tests**

`tests/unit/env.test.ts`:
```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { loadEnv } from '@/lib/env';

const ORIG = { ...process.env };

describe('loadEnv', () => {
  beforeEach(() => { process.env = { ...ORIG }; });
  afterEach(() => { process.env = { ...ORIG }; });

  it('throws when DATABASE_URL is missing', () => {
    delete process.env.DATABASE_URL;
    process.env.NEXTAUTH_SECRET = 'a'.repeat(48);
    process.env.NEXTAUTH_URL = 'http://localhost:3000';
    expect(() => loadEnv()).toThrow(/DATABASE_URL/);
  });

  it('throws when NEXTAUTH_SECRET is shorter than 32 bytes', () => {
    process.env.DATABASE_URL = 'postgres://u:p@h:5432/d';
    process.env.NEXTAUTH_SECRET = 'short';
    process.env.NEXTAUTH_URL = 'http://localhost:3000';
    expect(() => loadEnv()).toThrow(/NEXTAUTH_SECRET/);
  });

  it('throws when NEXTAUTH_URL is not a URL', () => {
    process.env.DATABASE_URL = 'postgres://u:p@h:5432/d';
    process.env.NEXTAUTH_SECRET = 'a'.repeat(48);
    process.env.NEXTAUTH_URL = 'not-a-url';
    expect(() => loadEnv()).toThrow(/NEXTAUTH_URL/);
  });

  it('returns parsed env on success', () => {
    process.env.DATABASE_URL = 'postgres://u:p@h:5432/d';
    process.env.NEXTAUTH_SECRET = 'a'.repeat(48);
    process.env.NEXTAUTH_URL = 'http://localhost:3000';
    process.env.PORT = '4000';
    const env = loadEnv();
    expect(env.PORT).toBe(4000);
    expect(env.LOG_LEVEL).toBe('info');
  });
});
```

- [ ] **Step 2: Run the test, expect failure**

Run: `pnpm test tests/unit/env.test.ts`
Expected: FAIL (`@/lib/env` not found).

- [ ] **Step 3: Implement `src/lib/env.ts`**

```ts
import { z } from 'zod';

const Schema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  NEXTAUTH_SECRET: z.string().min(32, 'NEXTAUTH_SECRET must be at least 32 bytes'),
  NEXTAUTH_URL: z.string().url('NEXTAUTH_URL must be a valid URL'),
  ADMIN_PASSWORD: z.string().optional(),
  PORT: z.coerce.number().int().positive().default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  PROCESS_DATABASE_URL: z.string().optional(),
});

export type Env = z.infer<typeof Schema>;

let cached: Env | null = null;

export function loadEnv(): Env {
  const parsed = Schema.safeParse(process.env);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`${issue.path.join('.')}: ${issue.message}`);
  }
  cached = parsed.data;
  return cached;
}

export function env(): Env {
  return cached ?? loadEnv();
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test tests/unit/env.test.ts`
Expected: PASS (4/4).

- [ ] **Step 5: Commit**

```bash
git add src/lib/env.ts tests/unit/env.test.ts
git commit -m "Add validated env loader"
```

---

## Task 7: Implement `lib/password.ts`

**Context:** Thin wrapper around `bcryptjs` at cost 12. Centralised so we don't sprinkle bcrypt calls throughout the code.

**Files:**
- Create: `src/lib/password.ts`, `tests/unit/password.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, it, expect } from 'vitest';
import { hashPassword, verifyPassword } from '@/lib/password';

describe('password', () => {
  it('hashes and verifies correctly', async () => {
    const hash = await hashPassword('correct-horse-battery-staple');
    expect(hash).not.toBe('correct-horse-battery-staple');
    expect(await verifyPassword('correct-horse-battery-staple', hash)).toBe(true);
  });

  it('rejects wrong password', async () => {
    const hash = await hashPassword('right');
    expect(await verifyPassword('wrong', hash)).toBe(false);
  });

  it('hash uses bcrypt with cost 12', async () => {
    const hash = await hashPassword('x');
    expect(hash).toMatch(/^\$2[aby]\$12\$/);
  });

  it('verifyPassword returns false on malformed hash without throwing', async () => {
    expect(await verifyPassword('anything', 'not-a-bcrypt-hash')).toBe(false);
  });
});
```

- [ ] **Step 2: Run the test, expect failure**

Run: `pnpm test tests/unit/password.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `src/lib/password.ts`**

```ts
import bcrypt from 'bcryptjs';

const COST = 12;

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, COST);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  try {
    return await bcrypt.compare(plain, hash);
  } catch {
    return false;
  }
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test tests/unit/password.test.ts`
Expected: PASS (4/4).

- [ ] **Step 5: Commit**

```bash
git add src/lib/password.ts tests/unit/password.test.ts
git commit -m "Add bcrypt password hash/verify helpers"
```

---

## Task 8: Implement `lib/rbac.ts`

**Context:** Pure module — no I/O. Role hierarchy + `hasRole` helper used by middleware and admin routes.

**Files:**
- Create: `src/lib/rbac.ts`, `tests/unit/rbac.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, it, expect } from 'vitest';
import { hasRole, ROLES } from '@/lib/rbac';

describe('hasRole', () => {
  it('admin satisfies all roles', () => {
    expect(hasRole('admin', 'admin')).toBe(true);
    expect(hasRole('admin', 'designer')).toBe(true);
    expect(hasRole('admin', 'viewer')).toBe(true);
  });

  it('designer satisfies designer and viewer, not admin', () => {
    expect(hasRole('designer', 'admin')).toBe(false);
    expect(hasRole('designer', 'designer')).toBe(true);
    expect(hasRole('designer', 'viewer')).toBe(true);
  });

  it('viewer satisfies only viewer', () => {
    expect(hasRole('viewer', 'admin')).toBe(false);
    expect(hasRole('viewer', 'designer')).toBe(false);
    expect(hasRole('viewer', 'viewer')).toBe(true);
  });

  it('ROLES exports the canonical list', () => {
    expect(ROLES).toEqual(['admin', 'designer', 'viewer']);
  });
});
```

- [ ] **Step 2: Run the test, expect failure**

Run: `pnpm test tests/unit/rbac.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/lib/rbac.ts`**

```ts
export const ROLES = ['admin', 'designer', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

const RANK: Record<Role, number> = { viewer: 1, designer: 2, admin: 3 };

export function hasRole(have: Role, need: Role): boolean {
  return RANK[have] >= RANK[need];
}

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test tests/unit/rbac.test.ts`
Expected: PASS (4/4).

- [ ] **Step 5: Commit**

```bash
git add src/lib/rbac.ts tests/unit/rbac.test.ts
git commit -m "Add role hierarchy and hasRole helper"
```

---

## Task 9: Implement `lib/logger.ts` (pino + request correlation IDs)

**Context:** Structured JSON logging via pino to stdout. A small `AsyncLocalStorage` wrapper attaches a correlation ID per request so any log line within a request handler picks it up automatically.

**Files:**
- Create: `src/lib/logger.ts`

- [ ] **Step 1: Write `src/lib/logger.ts`**

```ts
import { AsyncLocalStorage } from 'node:async_hooks';
import pino from 'pino';
import { env } from './env';

const baseLogger = pino({
  level: env().LOG_LEVEL,
  base: undefined,
  timestamp: pino.stdTimeFunctions.isoTime,
});

type Ctx = { correlationId: string };
const als = new AsyncLocalStorage<Ctx>();

export function withCorrelationId<T>(correlationId: string, fn: () => T): T {
  return als.run({ correlationId }, fn);
}

export function currentCorrelationId(): string | undefined {
  return als.getStore()?.correlationId;
}

export const logger = {
  debug: (obj: object, msg?: string) => baseLogger.debug({ ...obj, cid: currentCorrelationId() }, msg),
  info: (obj: object, msg?: string) => baseLogger.info({ ...obj, cid: currentCorrelationId() }, msg),
  warn: (obj: object, msg?: string) => baseLogger.warn({ ...obj, cid: currentCorrelationId() }, msg),
  error: (obj: object, msg?: string) => baseLogger.error({ ...obj, cid: currentCorrelationId() }, msg),
};
```

- [ ] **Step 2: Verify typecheck**

Run: `pnpm typecheck`
Expected: PASS.

No dedicated tests — wrapper around pino is trivial. Correlation flow is exercised indirectly via the API integration tests later.

- [ ] **Step 3: Commit**

```bash
git add src/lib/logger.ts
git commit -m "Add pino logger with correlation-id ALS context"
```

---

## Task 10: Implement `lib/audit.ts`

**Context:** Inline audit log helper. Phase 1 calls it from `authorize()` and from `/api/users`. The richer mutation-wrapping middleware comes in Phase 11.

**Files:**
- Create: `src/lib/audit.ts`, `tests/integration/audit.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { startTestDb } from '../helpers/db';
import { logAudit } from '@/lib/audit';
import { sql } from 'drizzle-orm';

describe('logAudit', () => {
  beforeEach(async () => {
    const { pool } = await startTestDb();
    // Ensure DATABASE_URL points at the test container for the duration of the test.
    process.env.DATABASE_URL = (await pool.query<{ uri: string }>(
      `SELECT 'unused' AS uri`,
    )).rows[0].uri;
  });

  it('inserts a row with all fields', async () => {
    const { db, pool } = await startTestDb();
    // Seed a user so the FK is satisfied
    const userId = (await pool.query<{ id: string }>(
      `INSERT INTO scada_app.users (username, email, password_hash, role)
       VALUES ('u', 'u@x', 'h', 'admin') RETURNING id`,
    )).rows[0].id;

    await logAudit({
      db,
      userId,
      action: 'user.create',
      resourceType: 'user',
      resourceId: userId,
      details: { username: 'u', role: 'admin' },
      ipAddress: '127.0.0.1',
    });

    const { rows } = await pool.query(
      `SELECT user_id, action, resource_type, resource_id, details, host(ip_address) AS ip
       FROM scada_app.audit_log`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].action).toBe('user.create');
    expect(rows[0].resource_type).toBe('user');
    expect(rows[0].details).toEqual({ username: 'u', role: 'admin' });
    expect(rows[0].ip).toBe('127.0.0.1');
  });

  it('accepts null userId (for login.failure)', async () => {
    const { db, pool } = await startTestDb();
    await logAudit({
      db,
      userId: null,
      action: 'login.failure',
      resourceType: 'user',
      resourceId: null,
      details: { username: 'ghost' },
      ipAddress: null,
    });
    const { rows } = await pool.query(`SELECT user_id, action FROM scada_app.audit_log`);
    expect(rows[0].user_id).toBeNull();
    expect(rows[0].action).toBe('login.failure');
  });
});
```

Note: ignore the `DATABASE_URL` shim in the first `beforeEach` — `logAudit` accepts the `db` instance directly so it does not consult env. Remove the shim if it's noisy.

Simplified `beforeEach`:
```ts
beforeEach(async () => { await startTestDb(); });
```

- [ ] **Step 2: Run, expect failure**

Run: `pnpm test tests/integration/audit.test.ts`
Expected: FAIL (`@/lib/audit` not found).

- [ ] **Step 3: Implement `src/lib/audit.ts`**

```ts
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { auditLog } from './db/schema';
import type * as schema from './db/schema';

export type AuditAction =
  | 'login.success'
  | 'login.failure'
  | 'user.create'
  | 'user.role_change'
  | 'user.deactivate';

export interface AuditEntry {
  db: NodePgDatabase<typeof schema>;
  userId: string | null;
  action: AuditAction;
  resourceType: string;
  resourceId: string | null;
  details?: Record<string, unknown>;
  ipAddress?: string | null;
}

export async function logAudit(entry: AuditEntry): Promise<void> {
  await entry.db.insert(auditLog).values({
    userId: entry.userId,
    action: entry.action,
    resourceType: entry.resourceType,
    resourceId: entry.resourceId,
    details: entry.details ?? {},
    ipAddress: entry.ipAddress ?? null,
  });
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `pnpm test tests/integration/audit.test.ts`
Expected: PASS (2/2).

- [ ] **Step 5: Commit**

```bash
git add src/lib/audit.ts tests/integration/audit.test.ts
git commit -m "Add audit log helper with integration tests"
```

---

## Task 11: Implement `lib/db/bootstrap.ts`

**Context:** Creates the default admin on first boot. Uses a Postgres advisory lock so two concurrent boots cannot both insert. Consumes `ADMIN_PASSWORD` only when the `users` table is empty.

**Files:**
- Create: `src/lib/db/bootstrap.ts`, `tests/integration/bootstrap.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { startTestDb } from '../helpers/db';
import { bootstrapDefaultAdmin } from '@/lib/db/bootstrap';
import { verifyPassword } from '@/lib/password';

const ORIG = { ...process.env };

describe('bootstrapDefaultAdmin', () => {
  beforeEach(async () => {
    await startTestDb();
    process.env = { ...ORIG };
  });
  afterEach(() => { process.env = { ...ORIG }; });

  it('throws when ADMIN_PASSWORD is unset and users table is empty', async () => {
    const { db } = await startTestDb();
    delete process.env.ADMIN_PASSWORD;
    await expect(bootstrapDefaultAdmin(db)).rejects.toThrow(/ADMIN_PASSWORD/);
  });

  it('throws when ADMIN_PASSWORD is too short', async () => {
    const { db } = await startTestDb();
    process.env.ADMIN_PASSWORD = 'short';
    await expect(bootstrapDefaultAdmin(db)).rejects.toThrow(/12/);
  });

  it('creates the default admin with bcrypt-hashed password', async () => {
    const { db, pool } = await startTestDb();
    process.env.ADMIN_PASSWORD = 'longenoughpassword';
    await bootstrapDefaultAdmin(db);
    const { rows } = await pool.query<{
      username: string; role: string; password_hash: string;
    }>(`SELECT username, role, password_hash FROM scada_app.users`);
    expect(rows).toHaveLength(1);
    expect(rows[0].username).toBe('admin');
    expect(rows[0].role).toBe('admin');
    expect(await verifyPassword('longenoughpassword', rows[0].password_hash)).toBe(true);
  });

  it('is idempotent: second run does not create another admin', async () => {
    const { db, pool } = await startTestDb();
    process.env.ADMIN_PASSWORD = 'longenoughpassword';
    await bootstrapDefaultAdmin(db);
    await bootstrapDefaultAdmin(db);
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM scada_app.users`);
    expect(rows[0].n).toBe(1);
  });

  it('does not require ADMIN_PASSWORD on a re-boot when users already exist', async () => {
    const { db, pool } = await startTestDb();
    process.env.ADMIN_PASSWORD = 'longenoughpassword';
    await bootstrapDefaultAdmin(db);
    delete process.env.ADMIN_PASSWORD;
    await expect(bootstrapDefaultAdmin(db)).resolves.not.toThrow();
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM scada_app.users`);
    expect(rows[0].n).toBe(1);
  });

  it('race-safe: two concurrent runs produce exactly one admin', async () => {
    const { db, pool } = await startTestDb();
    process.env.ADMIN_PASSWORD = 'longenoughpassword';
    await Promise.all([bootstrapDefaultAdmin(db), bootstrapDefaultAdmin(db)]);
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM scada_app.users`);
    expect(rows[0].n).toBe(1);
  });
});
```

- [ ] **Step 2: Run, expect failure**

Run: `pnpm test tests/integration/bootstrap.test.ts`
Expected: FAIL (module missing).

- [ ] **Step 3: Implement `src/lib/db/bootstrap.ts`**

```ts
import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { hashPassword } from '../password';
import { logger } from '../logger';
import { users } from './schema';
import type * as schema from './schema';

const BOOTSTRAP_LOCK_KEY = 97123_5050n; // arbitrary; documented constant

export async function bootstrapDefaultAdmin(db: NodePgDatabase<typeof schema>): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${BOOTSTRAP_LOCK_KEY})`);
    const [{ count }] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(users);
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
    logger.info({}, 'bootstrap created default admin');
  });
}
```

- [ ] **Step 4: Run the tests**

Run: `pnpm test tests/integration/bootstrap.test.ts`
Expected: PASS (6/6).

- [ ] **Step 5: Commit**

```bash
git add src/lib/db/bootstrap.ts tests/integration/bootstrap.test.ts
git commit -m "Add bootstrap default admin with advisory-lock idempotency"
```

---

## Task 12: Implement `lib/auth.ts` (NextAuth Credentials authorize)

**Context:** NextAuth v5 with a Credentials provider, JWT session, and role on the token. The implementation uses a **three-file split** required by Next.js Edge runtime constraints:

- `src/lib/auth.config.ts` — Edge-safe config: JWT/session callbacks, base NextAuth options. **No `pg` import.** Used by both `middleware-auth.ts` and `auth.ts`.
- `src/lib/auth.ts` — Full config: spreads `authConfig`, adds the Credentials provider (imports `pg` indirectly). Exports `{ handlers, auth, signIn, signOut }` and `authorizeCredentials`.
- `src/lib/middleware-auth.ts` — Thin re-export created in Task 15: `export const { auth } = NextAuth(authConfig)`. Used exclusively by `src/middleware.ts`.

The Credentials `authorize()` is the only piece we test directly (NextAuth internals are out of scope).

**Files:**
- Create: `src/lib/auth.config.ts`, `src/lib/auth.ts`, `src/types/next-auth.d.ts`, `tests/integration/auth-authorize.test.ts`

- [ ] **Step 1: Augment NextAuth session/JWT types**

`src/types/next-auth.d.ts`:
```ts
import type { Role } from '@/lib/rbac';
import type { DefaultSession } from 'next-auth';

declare module 'next-auth' {
  interface Session {
    user: { id: string; role: Role } & DefaultSession['user'];
  }
  interface User { role?: Role; id?: string }
}

declare module 'next-auth/jwt' {
  interface JWT { uid?: string; role?: Role }
}
```

- [ ] **Step 2: Write the failing tests**

```ts
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { startTestDb } from '../helpers/db';
import { hashPassword } from '@/lib/password';

// next-auth and its Credentials provider must be mocked before importing auth.ts,
// because auth.ts calls NextAuth() at module load time (which would attempt DB access).
vi.mock('next-auth', () => ({
  default: vi.fn(() => ({ handlers: {}, auth: vi.fn(), signIn: vi.fn(), signOut: vi.fn() })),
}));
vi.mock('next-auth/providers/credentials', () => ({ default: vi.fn() }));

import { authorizeCredentials } from '@/lib/auth';

const ORIG = { ...process.env };

async function seedUser(opts: {
  username: string; password: string; role: 'admin' | 'designer' | 'viewer'; active?: boolean;
}) {
  const { pool } = await startTestDb();
  const hash = await hashPassword(opts.password);
  await pool.query(
    `INSERT INTO scada_app.users (username, email, password_hash, role, is_active)
     VALUES ($1, $2, $3, $4, $5)`,
    [opts.username, `${opts.username}@x`, hash, opts.role, opts.active ?? true],
  );
}

describe('authorizeCredentials', () => {
  beforeEach(async () => { await startTestDb(); process.env = { ...ORIG }; });
  afterEach(() => { process.env = { ...ORIG }; });

  it('returns user on correct credentials and writes login.success audit', async () => {
    await seedUser({ username: 'alice', password: 'pw1234567', role: 'designer' });
    const result = await authorizeCredentials({ username: 'alice', password: 'pw1234567' }, '1.2.3.4');
    expect(result).not.toBeNull();
    expect(result!.role).toBe('designer');

    const { pool } = await startTestDb();
    const { rows } = await pool.query(
      `SELECT action FROM scada_app.audit_log WHERE action = 'login.success'`,
    );
    expect(rows).toHaveLength(1);
  });

  it('returns null on wrong password and writes login.failure', async () => {
    await seedUser({ username: 'alice', password: 'pw1234567', role: 'viewer' });
    const result = await authorizeCredentials({ username: 'alice', password: 'wrong' }, '1.2.3.4');
    expect(result).toBeNull();
    const { pool } = await startTestDb();
    const { rows } = await pool.query(
      `SELECT action, details FROM scada_app.audit_log WHERE action = 'login.failure'`,
    );
    expect(rows[0].details).toEqual({ username: 'alice' });
  });

  it('returns null for unknown username and writes login.failure', async () => {
    const result = await authorizeCredentials({ username: 'ghost', password: 'x' }, null);
    expect(result).toBeNull();
    const { pool } = await startTestDb();
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM scada_app.audit_log WHERE action = 'login.failure'`,
    );
    expect(rows[0].n).toBe(1);
  });

  it('refuses inactive users', async () => {
    await seedUser({ username: 'bob', password: 'pw1234567', role: 'viewer', active: false });
    const result = await authorizeCredentials({ username: 'bob', password: 'pw1234567' }, null);
    expect(result).toBeNull();
  });

  it('updates last_login on success', async () => {
    await seedUser({ username: 'alice', password: 'pw1234567', role: 'admin' });
    await authorizeCredentials({ username: 'alice', password: 'pw1234567' }, null);
    const { pool } = await startTestDb();
    const { rows } = await pool.query(`SELECT last_login FROM scada_app.users WHERE username='alice'`);
    expect(rows[0].last_login).not.toBeNull();
  });
});
```

- [ ] **Step 3: Run, expect failure**

Run: `pnpm test tests/integration/auth-authorize.test.ts`
Expected: FAIL.

- [ ] **Step 4a: Implement `src/lib/auth.config.ts`** (Edge-safe — no Node.js-only imports)

```ts
import type { NextAuthConfig } from 'next-auth';
import type { Role } from './rbac';

export interface AuthorizedUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export const authConfig: NextAuthConfig = {
  session: { strategy: 'jwt', maxAge: 8 * 60 * 60 },
  pages: { signIn: '/login' },
  trustHost: true,
  providers: [],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.uid = (user as AuthorizedUser).id;
        token.role = (user as AuthorizedUser).role;
      }
      return token;
    },
    async session({ session, token }) {
      if (token.uid && token.role) {
        session.user.id = token.uid as string;
        session.user.role = token.role as Role;
      }
      return session;
    },
  },
};
```

- [ ] **Step 4b: Implement `src/lib/auth.ts`** (Node.js — spreads authConfig, adds Credentials provider)

```ts
import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { eq, and } from 'drizzle-orm';
import { getDb } from './db/client';
import { users } from './db/schema';
import { verifyPassword } from './password';
import { logAudit } from './audit';
import { isRole } from './rbac';
import { logger } from './logger';
import { authConfig, type AuthorizedUser } from './auth.config';

export type { AuthorizedUser };

export async function authorizeCredentials(
  creds: { username?: string; password?: string },
  ip: string | null,
): Promise<AuthorizedUser | null> {
  const db = getDb();
  const username = String(creds.username ?? '').trim();
  const password = String(creds.password ?? '');

  if (!username || !password) {
    await logAudit({
      db, userId: null, action: 'login.failure', resourceType: 'user',
      resourceId: null, details: { username }, ipAddress: ip,
    });
    return null;
  }

  const [user] = await db
    .select()
    .from(users)
    .where(and(eq(users.username, username), eq(users.isActive, true)))
    .limit(1);

  let ok = false;
  if (user) ok = await verifyPassword(password, user.passwordHash);

  if (!ok || !user || !isRole(user.role)) {
    await logAudit({
      db, userId: null, action: 'login.failure', resourceType: 'user',
      resourceId: null, details: { username }, ipAddress: ip,
    });
    return null;
  }

  await db.update(users).set({ lastLogin: new Date() }).where(eq(users.id, user.id));
  await logAudit({
    db, userId: user.id, action: 'login.success', resourceType: 'user',
    resourceId: user.id, details: {}, ipAddress: ip,
  });

  logger.info({ userId: user.id, username: user.username }, 'login success');
  return {
    id: user.id,
    name: user.displayName ?? user.username,
    email: user.email,
    role: user.role,
  };
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: { username: {}, password: {} },
      async authorize(creds, req) {
        const ip = (req?.headers?.get?.('x-forwarded-for') ?? null) as string | null;
        return authorizeCredentials(creds as { username?: string; password?: string }, ip);
      },
    }),
  ],
});
```

- [ ] **Step 5: Run the tests**

Run: `pnpm test tests/integration/auth-authorize.test.ts`
Expected: PASS (5/5).

- [ ] **Step 6: Commit**

```bash
git add src/lib/auth.config.ts src/lib/auth.ts src/types/next-auth.d.ts tests/integration/auth-authorize.test.ts
git commit -m "Add NextAuth Credentials provider with authorize() tests"
```

---

## Task 13: Wire NextAuth route handlers

**Context:** Mounts the NextAuth `handlers` at `/api/auth/[...nextauth]`. Nothing else.

**Files:**
- Create: `src/app/api/auth/[...nextauth]/route.ts`

- [ ] **Step 1: Create the route file**

`src/app/api/auth/[...nextauth]/route.ts`:
```ts
import { handlers } from '@/lib/auth';

export const { GET, POST } = handlers;
```

- [ ] **Step 2: Verify it compiles**

Run: `pnpm typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add src/app/api/auth/[...nextauth]/route.ts
git commit -m "Mount NextAuth route handlers"
```

---

## Task 14: Implement in-memory rate limiter for /login

**Context:** A simple sliding-window limiter keyed by IP, used inside `authorizeCredentials`. 10 attempts per 15 minutes. Acceptable for the single-instance Phase 1 deployment.

**Files:**
- Create: `src/lib/rate-limit.ts`, `tests/unit/rate-limit.test.ts`
- Modify: `src/lib/auth.ts` (wrap authorize with the limiter)

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createRateLimiter } from '@/lib/rate-limit';

describe('createRateLimiter', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-01-01T00:00:00Z')); });

  it('allows up to N attempts in the window', () => {
    const rl = createRateLimiter({ max: 3, windowMs: 60_000 });
    expect(rl.tryConsume('a')).toBe(true);
    expect(rl.tryConsume('a')).toBe(true);
    expect(rl.tryConsume('a')).toBe(true);
    expect(rl.tryConsume('a')).toBe(false);
  });

  it('resets after the window passes', () => {
    const rl = createRateLimiter({ max: 2, windowMs: 60_000 });
    expect(rl.tryConsume('x')).toBe(true);
    expect(rl.tryConsume('x')).toBe(true);
    expect(rl.tryConsume('x')).toBe(false);
    vi.advanceTimersByTime(60_001);
    expect(rl.tryConsume('x')).toBe(true);
  });

  it('keys are independent', () => {
    const rl = createRateLimiter({ max: 1, windowMs: 60_000 });
    expect(rl.tryConsume('a')).toBe(true);
    expect(rl.tryConsume('b')).toBe(true);
  });

  it('null key shares a single bucket', () => {
    const rl = createRateLimiter({ max: 2, windowMs: 60_000 });
    expect(rl.tryConsume(null)).toBe(true);
    expect(rl.tryConsume(null)).toBe(true);
    expect(rl.tryConsume(null)).toBe(false);
  });
});
```

- [ ] **Step 2: Run, expect failure**

Run: `pnpm test tests/unit/rate-limit.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/lib/rate-limit.ts`**

```ts
export interface RateLimiter {
  tryConsume(key: string | null): boolean;
}

export function createRateLimiter(opts: { max: number; windowMs: number }): RateLimiter {
  const buckets = new Map<string, number[]>();
  const ANON = '__anon__';
  return {
    tryConsume(key: string | null) {
      const k = key ?? ANON;
      const now = Date.now();
      const cutoff = now - opts.windowMs;
      const arr = (buckets.get(k) ?? []).filter((t) => t > cutoff);
      if (arr.length >= opts.max) {
        buckets.set(k, arr);
        return false;
      }
      arr.push(now);
      buckets.set(k, arr);
      return true;
    },
  };
}

export const loginRateLimiter = createRateLimiter({ max: 10, windowMs: 15 * 60_000 });
```

- [ ] **Step 4: Run the unit tests**

Run: `pnpm test tests/unit/rate-limit.test.ts`
Expected: PASS (4/4).

- [ ] **Step 5: Modify `src/lib/auth.ts` to apply the limiter**

In `src/lib/auth.ts`, import the limiter and consult it at the very top of `authorizeCredentials` before any DB work:

```ts
import { loginRateLimiter } from './rate-limit';
// ...
export async function authorizeCredentials(
  creds: { username?: string; password?: string },
  ip: string | null,
): Promise<AuthorizedUser | null> {
  if (!loginRateLimiter.tryConsume(ip)) {
    logger.warn({ ip }, 'login rate limit exceeded');
    return null;
  }
  // ... existing logic
}
```

- [ ] **Step 6: Re-run the auth integration tests**

Run: `pnpm test tests/integration/auth-authorize.test.ts`
Expected: PASS (5/5). The 10/15min budget is far above any single test.

- [ ] **Step 7: Commit**

```bash
git add src/lib/rate-limit.ts tests/unit/rate-limit.test.ts src/lib/auth.ts
git commit -m "Add login rate limiter (10 / 15 min / IP)"
```

---

## Task 15: Implement `src/middleware.ts` (route protection)

**Context:** Single middleware enforces three rules: unauthenticated → `/login`, `/admin/*` and `/api/users/*` admin-only, `*/edit` paths designer+ only.

**Files:**
- Create: `src/lib/middleware-auth.ts`, `src/middleware.ts`, `tests/integration/middleware.test.ts`

- [ ] **Step 1a: Create `src/lib/middleware-auth.ts`**

This thin re-export uses only the Edge-safe `authConfig` so Next.js middleware can import it without pulling in `pg`:

```ts
import NextAuth from 'next-auth';
import { authConfig } from './auth.config';
export const { auth } = NextAuth(authConfig);
```

- [ ] **Step 1b: Write the failing tests**

`tests/integration/middleware.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import middleware from '@/middleware';

// Mock the Edge-safe auth re-export, not the full auth.ts
vi.mock('@/lib/middleware-auth', () => ({
  auth: vi.fn(),
}));
import { auth } from '@/lib/middleware-auth';

beforeEach(() => { vi.clearAllMocks(); });

function req(path: string) {
  return new NextRequest(new URL(`http://localhost:3000${path}`));
}

function setSession(session: unknown) {
  (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(session);
}

describe('middleware', () => {
  it('redirects unauthenticated requests to /login with next param', async () => {
    setSession(null);
    const res = await middleware(req('/displays'));
    expect(res?.status).toBe(307);
    expect(res?.headers.get('location')).toContain('/login?next=%2Fdisplays');
  });

  it('lets /login through unauthenticated', async () => {
    setSession(null);
    const res = await middleware(req('/login'));
    expect(res).toBeUndefined();
  });

  it('lets /api/health through unauthenticated', async () => {
    setSession(null);
    const res = await middleware(req('/api/health'));
    expect(res).toBeUndefined();
  });

  it('redirects viewer trying /admin/users to /displays', async () => {
    setSession({ user: { id: 'u', role: 'viewer' } });
    const res = await middleware(req('/admin/users'));
    expect(res?.status).toBe(307);
    expect(res?.headers.get('location')).toContain('/displays');
  });

  it('returns 403 JSON for designer hitting /api/users', async () => {
    setSession({ user: { id: 'u', role: 'designer' } });
    const res = await middleware(req('/api/users'));
    expect(res?.status).toBe(403);
    expect(res?.headers.get('content-type')).toContain('application/json');
  });

  it('admin passes through /admin/users', async () => {
    setSession({ user: { id: 'u', role: 'admin' } });
    const res = await middleware(req('/admin/users'));
    expect(res).toBeUndefined();
  });

  it('viewer is redirected away from */edit', async () => {
    setSession({ user: { id: 'u', role: 'viewer' } });
    const res = await middleware(req('/displays/x/edit'));
    expect(res?.status).toBe(307);
    expect(res?.headers.get('location')).toContain('/displays/x');
    expect(res?.headers.get('location')).not.toContain('/edit');
  });

  it('designer passes through */edit', async () => {
    setSession({ user: { id: 'u', role: 'designer' } });
    const res = await middleware(req('/displays/x/edit'));
    expect(res).toBeUndefined();
  });

  it('strips absolute URLs from next param', async () => {
    setSession(null);
    const res = await middleware(req('//evil.com'));
    expect(res?.headers.get('location')).not.toContain('evil.com');
  });
});
```

- [ ] **Step 2: Run, expect failure**

Run: `pnpm test tests/integration/middleware.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/middleware.ts`**

```ts
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/middleware-auth';
import { hasRole, isRole } from '@/lib/rbac';

const PUBLIC_PREFIXES = ['/login', '/api/auth', '/api/health', '/_next', '/favicon'];

function isPublic(pathname: string): boolean {
  return PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

function safeNext(raw: string | null | undefined): string {
  if (!raw) return '/displays';
  if (!raw.startsWith('/')) return '/displays';
  if (raw.startsWith('//')) return '/displays';
  return raw;
}

export default async function middleware(req: NextRequest): Promise<NextResponse | undefined> {
  const { pathname, search } = req.nextUrl;
  if (isPublic(pathname)) return;

  const session = await auth();
  const role = session?.user?.role;

  if (!session?.user || !isRole(role)) {
    const next = encodeURIComponent(safeNext(pathname + (search ?? '')));
    return NextResponse.redirect(new URL(`/login?next=${next}`, req.url));
  }

  const isAdminArea =
    pathname.startsWith('/admin') ||
    pathname.startsWith('/api/users');

  if (isAdminArea && !hasRole(role, 'admin')) {
    if (pathname.startsWith('/api')) {
      return NextResponse.json({ error: 'admin_required' }, { status: 403 });
    }
    return NextResponse.redirect(new URL('/displays', req.url));
  }

  if (pathname.endsWith('/edit') || pathname.includes('/edit/')) {
    if (!hasRole(role, 'designer')) {
      const stripped = pathname.replace(/\/edit(\/.*)?$/, '$1') || '/displays';
      return NextResponse.redirect(new URL(stripped, req.url));
    }
  }

  return;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
```

- [ ] **Step 4: Run the tests**

Run: `pnpm test tests/integration/middleware.test.ts`
Expected: PASS (9/9).

- [ ] **Step 5: Commit**

```bash
git add src/lib/middleware-auth.ts src/middleware.ts tests/integration/middleware.test.ts
git commit -m "Add NextAuth-aware middleware for route protection"
```

---

## Task 16: Implement `/api/health`

**Context:** Public health probe. 200 when the DB pool answers a `SELECT 1`, 503 otherwise.

**Files:**
- Create: `src/app/api/health/route.ts`, `tests/integration/health.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect, afterEach } from 'vitest';
import { startTestDb, TEST_DB_URL } from '../helpers/db';
import { GET } from '@/app/api/health/route';
import { closeDb } from '@/lib/db/client';

describe('GET /api/health', () => {
  afterEach(async () => {
    // Always restore a working pool pointing at the test DB so other test
    // files don't inherit a poisoned DATABASE_URL.
    await closeDb();
    await startTestDb();
    process.env.DATABASE_URL = TEST_DB_URL;
  });

  it('returns 200 with db ok when reachable', async () => {
    await startTestDb();
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('ok');
    expect(body.db).toBe('ok');
    expect(typeof body.uptimeSec).toBe('number');
  });

  it('returns 503 with db error when pool fails', async () => {
    process.env.DATABASE_URL = 'postgres://x:y@127.0.0.1:1/none';
    await closeDb(); // drop the cached good pool so getDb() rebuilds with the bad URL
    const res = await GET();
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.status).toBe('error');
    expect(body.db).toBe('error');
  });
});
```

- [ ] **Step 2: Run, expect failure**

Run: `pnpm test tests/integration/health.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/app/api/health/route.ts`**

```ts
import { sql } from 'drizzle-orm';
import { getDb } from '@/lib/db/client';
import { logger } from '@/lib/logger';

export async function GET(): Promise<Response> {
  const start = Date.now();
  try {
    await getDb().execute(sql`SELECT 1`);
    return Response.json({
      status: 'ok',
      db: 'ok',
      latencyMs: Date.now() - start,
      uptimeSec: Math.floor(process.uptime()),
    });
  } catch (e) {
    logger.error({ err: (e as Error).message }, 'health check failed');
    return Response.json(
      { status: 'error', db: 'error', error: 'db_unreachable' },
      { status: 503 },
    );
  }
}
```

- [ ] **Step 4: Run the tests; fix the test container reset issue**

Run: `pnpm test tests/integration/health.test.ts`
Expected: PASS (2/2). If the second test bleeds state into others, switch the order of the tests in the file (`good` first, `bad` last) or restore the pool with `closeDb()` + restoring `DATABASE_URL` and a fresh `startTestDb()` call.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/health/route.ts tests/integration/health.test.ts
git commit -m "Add /api/health endpoint with DB connectivity check"
```

---

## Task 17: Implement `/api/users` GET + POST

**Context:** Admin-only. `GET` returns the list. `POST` validates inputs with zod, hashes the password, inserts, returns 201 + audit. Conflict on unique username/email returns 409.

**Files:**
- Create: `src/app/api/users/route.ts`, `tests/integration/users-api.test.ts`

- [ ] **Step 1: Write the failing tests** (GET + POST scope; PATCH tests come in Task 18)

`tests/integration/users-api.test.ts` (note: `vi.mock` calls are hoisted by Vitest so they apply to all imports below):

```ts
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { startTestDb } from '../helpers/db';
import { hashPassword } from '@/lib/password';

vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({ user: { id: 'will-be-overridden', role: 'admin' } }),
}));

import { auth } from '@/lib/auth';
import { GET, POST } from '@/app/api/users/route';

async function seedAdmin() {
  const { pool } = await startTestDb();
  const hash = await hashPassword('adminpassword');
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.users (username, email, password_hash, role)
     VALUES ('admin','a@x',$1,'admin') RETURNING id`,
    [hash],
  );
  // Make audit FKs valid by pointing the mocked session at the real admin id.
  (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    user: { id: rows[0].id, role: 'admin' },
  });
  return rows[0].id;
}

function adminReq(body?: unknown) {
  return new Request('http://localhost/api/users', {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
}

describe('GET /api/users', () => {
  beforeEach(async () => { await startTestDb(); });

  it('returns the user list sorted by createdAt desc and excludes password hash', async () => {
    await seedAdmin();
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toHaveLength(1);
    expect(body[0].username).toBe('admin');
    expect(body[0]).not.toHaveProperty('passwordHash');
  });
});

describe('POST /api/users', () => {
  beforeEach(async () => { await startTestDb(); });

  it('creates a user and writes audit', async () => {
    await seedAdmin();
    const res = await POST(
      adminReq({ username: 'alice', email: 'alice@x', password: 'pw1234567', role: 'designer' }),
    );
    expect(res.status).toBe(201);
    const { pool } = await startTestDb();
    const { rows } = await pool.query(
      `SELECT username, role FROM scada_app.users WHERE username='alice'`,
    );
    expect(rows[0].role).toBe('designer');
    const { rows: audit } = await pool.query(
      `SELECT details FROM scada_app.audit_log WHERE action='user.create'`,
    );
    expect(audit[0].details.username).toBe('alice');
    expect(audit[0].details.role).toBe('designer');
  });

  it('rejects short passwords with 400', async () => {
    await seedAdmin();
    const res = await POST(adminReq({ username: 'b', email: 'b@x', password: 'x', role: 'viewer' }));
    expect(res.status).toBe(400);
  });

  it('rejects invalid username with 400', async () => {
    await seedAdmin();
    const res = await POST(adminReq({ username: 'AB', email: 'b@x', password: 'pw1234567', role: 'viewer' }));
    expect(res.status).toBe(400);
  });

  it('rejects invalid role with 400', async () => {
    await seedAdmin();
    const res = await POST(adminReq({ username: 'b', email: 'b@x', password: 'pw1234567', role: 'root' }));
    expect(res.status).toBe(400);
  });

  it('returns 409 on duplicate username', async () => {
    await seedAdmin();
    const body = { username: 'alice', email: 'alice@x', password: 'pw1234567', role: 'viewer' };
    await POST(adminReq(body));
    const res = await POST(adminReq({ ...body, email: 'alice2@x' }));
    expect(res.status).toBe(409);
  });
});
```

- [ ] **Step 2: Run, expect failure**

Run: `pnpm test tests/integration/users-api.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/app/api/users/route.ts`**

```ts
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { desc, eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { users } from '@/lib/db/schema';
import { hashPassword } from '@/lib/password';
import { logAudit } from '@/lib/audit';
import { ROLES } from '@/lib/rbac';

const CreateBody = z.object({
  username: z.string().regex(/^[a-z0-9._-]{3,100}$/, 'invalid username'),
  email: z.string().email(),
  password: z.string().min(8, 'password must be >= 8 chars'),
  role: z.enum(ROLES),
  displayName: z.string().max(255).optional(),
});

export async function GET(): Promise<Response> {
  const db = getDb();
  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      email: users.email,
      displayName: users.displayName,
      role: users.role,
      isActive: users.isActive,
      lastLogin: users.lastLogin,
      createdAt: users.createdAt,
    })
    .from(users)
    .orderBy(desc(users.createdAt));
  return Response.json(rows);
}

export async function POST(req: NextRequest | Request): Promise<Response> {
  const session = await auth();
  const adminId = session?.user?.id ?? null;
  const ip = (req.headers as Headers).get?.('x-forwarded-for') ?? null;

  let raw: unknown;
  try { raw = await req.json(); } catch { return Response.json({ error: 'invalid_json' }, { status: 400 }); }
  const parsed = CreateBody.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: 'invalid_input', issues: parsed.error.flatten() }, { status: 400 });
  }
  const body = parsed.data;
  const db = getDb();
  const passwordHash = await hashPassword(body.password);

  try {
    const [created] = await db
      .insert(users)
      .values({
        username: body.username,
        email: body.email,
        passwordHash,
        role: body.role,
        displayName: body.displayName ?? null,
      })
      .returning({ id: users.id, username: users.username, role: users.role });

    await logAudit({
      db, userId: adminId, action: 'user.create', resourceType: 'user',
      resourceId: created.id,
      details: { id: created.id, username: created.username, role: created.role },
      ipAddress: ip,
    });
    return Response.json(created, { status: 201 });
  } catch (e: unknown) {
    // Postgres unique violation = code 23505
    if (e && typeof e === 'object' && 'code' in e && (e as { code: string }).code === '23505') {
      return Response.json({ error: 'username_or_email_taken' }, { status: 409 });
    }
    throw e;
  }
}
```

- [ ] **Step 4: Run the tests**

Run: `pnpm test tests/integration/users-api.test.ts`
Expected: PASS (6/6).

- [ ] **Step 5: Commit**

```bash
git add src/app/api/users/route.ts tests/integration/users-api.test.ts
git commit -m "Add admin user list + create API with validation and audit"
```

---

## Task 18: Implement `/api/users/:id` PATCH (role / isActive + safety rules)

**Context:** One field per request. Three safety rules enforced inside a transaction holding a row lock on the target user. The last-admin guard lives in its own pure module so it can be unit-tested directly (Next.js route files can only export HTTP method handlers + a handful of special names, so the guard cannot live in `route.ts`).

**Files:**
- Create: `src/lib/admin-guards.ts`, `src/app/api/users/[id]/route.ts`
- Modify: `tests/integration/users-api.test.ts` (append PATCH tests + last-admin guard test)

- [ ] **Step 1: Append PATCH integration tests to `tests/integration/users-api.test.ts`**

```ts
import { PATCH } from '@/app/api/users/[id]/route';
import { wouldRemoveLastAdmin } from '@/lib/admin-guards';

function patchReq(id: string, body: unknown) {
  return new Request(`http://localhost/api/users/${id}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function seedExtraAdmin(username: string) {
  const { pool } = await startTestDb();
  const hash = await hashPassword('pw1234567');
  return (await pool.query<{ id: string }>(
    `INSERT INTO scada_app.users (username, email, password_hash, role)
     VALUES ($1, $1 || '@x', $2, 'admin') RETURNING id`,
    [username, hash],
  )).rows[0].id;
}

async function seedDesigner(username = 'alice') {
  const { pool } = await startTestDb();
  const hash = await hashPassword('pw1234567');
  return (await pool.query<{ id: string }>(
    `INSERT INTO scada_app.users (username, email, password_hash, role)
     VALUES ($1, $1 || '@x', $2, 'designer') RETURNING id`,
    [username, hash],
  )).rows[0].id;
}

describe('PATCH /api/users/:id', () => {
  beforeEach(async () => { await startTestDb(); });

  it('changes role and writes audit', async () => {
    const adminId = await seedAdmin();
    const targetId = await seedDesigner();
    (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: { id: adminId, role: 'admin' },
    });
    const res = await PATCH(
      patchReq(targetId, { role: 'admin' }),
      { params: Promise.resolve({ id: targetId }) },
    );
    expect(res.status).toBe(200);
    const { pool } = await startTestDb();
    const { rows } = await pool.query(`SELECT role FROM scada_app.users WHERE id=$1`, [targetId]);
    expect(rows[0].role).toBe('admin');
    const { rows: a } = await pool.query(
      `SELECT details FROM scada_app.audit_log WHERE action='user.role_change'`,
    );
    expect(a[0].details).toEqual({ before: 'designer', after: 'admin' });
  });

  it('deactivates a user and writes audit', async () => {
    const adminId = await seedAdmin();
    const targetId = await seedDesigner();
    (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: { id: adminId, role: 'admin' },
    });
    const res = await PATCH(
      patchReq(targetId, { isActive: false }),
      { params: Promise.resolve({ id: targetId }) },
    );
    expect(res.status).toBe(200);
    const { pool } = await startTestDb();
    const { rows } = await pool.query(`SELECT is_active FROM scada_app.users WHERE id=$1`, [targetId]);
    expect(rows[0].is_active).toBe(false);
  });

  it('rejects self-deactivation with 400', async () => {
    const adminId = await seedAdmin();
    (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: { id: adminId, role: 'admin' },
    });
    const res = await PATCH(
      patchReq(adminId, { isActive: false }),
      { params: Promise.resolve({ id: adminId }) },
    );
    expect(res.status).toBe(400);
  });

  it('rejects self role change with 400', async () => {
    const adminId = await seedAdmin();
    (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: { id: adminId, role: 'admin' },
    });
    const res = await PATCH(
      patchReq(adminId, { role: 'designer' }),
      { params: Promise.resolve({ id: adminId }) },
    );
    expect(res.status).toBe(400);
  });

  it('returns 409 when demoting the only other active admin', async () => {
    // Caller is admin A; only-other-admin is admin B; A asks to demote B.
    // Removing B leaves only A active — fine. So set up: A is caller, B is target,
    // and ALSO mark A as already inactive in the DB so removing B drops active-admin-count to 0.
    // (auth() is mocked, so we can pretend an "inactive" caller is still authenticated.)
    const callerId = await seedAdmin();              // 'admin', active
    const targetId = await seedExtraAdmin('admin2'); // active
    const { pool } = await startTestDb();
    // Mark caller inactive in the DB so the only active admin is `targetId`.
    await pool.query(`UPDATE scada_app.users SET is_active = false WHERE id = $1`, [callerId]);
    (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: { id: callerId, role: 'admin' },
    });
    const res = await PATCH(
      patchReq(targetId, { role: 'designer' }),
      { params: Promise.resolve({ id: targetId }) },
    );
    expect(res.status).toBe(409);
  });

  it('returns 409 when deactivating the only active admin', async () => {
    const callerId = await seedAdmin();
    const targetId = await seedExtraAdmin('admin2');
    const { pool } = await startTestDb();
    await pool.query(`UPDATE scada_app.users SET is_active = false WHERE id = $1`, [callerId]);
    (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: { id: callerId, role: 'admin' },
    });
    const res = await PATCH(
      patchReq(targetId, { isActive: false }),
      { params: Promise.resolve({ id: targetId }) },
    );
    expect(res.status).toBe(409);
  });

  it('returns 404 for unknown target id', async () => {
    const callerId = await seedAdmin();
    (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      user: { id: callerId, role: 'admin' },
    });
    const fake = '00000000-0000-0000-0000-000000000000';
    const res = await PATCH(
      patchReq(fake, { role: 'designer' }),
      { params: Promise.resolve({ id: fake }) },
    );
    expect(res.status).toBe(404);
  });
});

describe('wouldRemoveLastAdmin (pure helper)', () => {
  beforeEach(async () => { await startTestDb(); });

  it('returns true when target is the only active admin and change demotes them', async () => {
    const { db } = await startTestDb();
    const onlyAdmin = await seedAdmin();
    expect(await wouldRemoveLastAdmin(db, onlyAdmin, { role: 'designer' })).toBe(true);
    expect(await wouldRemoveLastAdmin(db, onlyAdmin, { isActive: false })).toBe(true);
  });

  it('returns false when another active admin exists', async () => {
    const { db } = await startTestDb();
    const a = await seedAdmin();
    await seedExtraAdmin('admin2');
    expect(await wouldRemoveLastAdmin(db, a, { role: 'designer' })).toBe(false);
  });

  it('returns false when target is not an active admin', async () => {
    const { db } = await startTestDb();
    const designerId = await seedDesigner('not_admin');
    expect(await wouldRemoveLastAdmin(db, designerId, { role: 'viewer' })).toBe(false);
  });

  it('returns false when the change keeps the target an active admin', async () => {
    const { db } = await startTestDb();
    const a = await seedAdmin();
    expect(await wouldRemoveLastAdmin(db, a, { role: 'admin' })).toBe(false);
    expect(await wouldRemoveLastAdmin(db, a, { isActive: true })).toBe(false);
  });
});
```

- [ ] **Step 2: Run, expect failure**

Run: `pnpm test tests/integration/users-api.test.ts`
Expected: FAIL (`@/lib/admin-guards` and the PATCH route do not exist).

- [ ] **Step 3: Implement `src/lib/admin-guards.ts`**

```ts
import { eq, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { users } from './db/schema';
import type * as schema from './db/schema';
import type { Role } from './rbac';

export type PatchChange = { role?: Role } | { isActive?: boolean };

export async function wouldRemoveLastAdmin(
  db: NodePgDatabase<typeof schema>,
  targetId: string,
  change: PatchChange,
): Promise<boolean> {
  const [target] = await db
    .select({ role: users.role, isActive: users.isActive })
    .from(users)
    .where(eq(users.id, targetId))
    .limit(1);
  if (!target) return false;
  if (!(target.role === 'admin' && target.isActive)) return false;

  const wouldRemove =
    'role' in change ? change.role !== 'admin' :
    'isActive' in change ? change.isActive === false :
    false;
  if (!wouldRemove) return false;

  const result = await db.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n
        FROM scada_app.users
        WHERE role = 'admin' AND is_active = true AND id <> ${targetId}`,
  );
  const n = (result.rows[0] as { n: number }).n;
  return n === 0;
}
```

- [ ] **Step 4: Implement `src/app/api/users/[id]/route.ts`**

```ts
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { eq, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { users } from '@/lib/db/schema';
import { logAudit, type AuditAction } from '@/lib/audit';
import { ROLES } from '@/lib/rbac';
import { wouldRemoveLastAdmin } from '@/lib/admin-guards';
import type * as schema from '@/lib/db/schema';

const PatchBody = z.union([
  z.object({ role: z.enum(ROLES) }).strict(),
  z.object({ isActive: z.boolean() }).strict(),
]);

export async function PATCH(
  req: NextRequest | Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  const callerId = session?.user?.id ?? null;
  const ip = (req.headers as Headers).get?.('x-forwarded-for') ?? null;
  const { id: targetId } = await ctx.params;

  let raw: unknown;
  try { raw = await req.json(); }
  catch { return Response.json({ error: 'invalid_json' }, { status: 400 }); }
  const parsed = PatchBody.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: 'invalid_input', issues: parsed.error.flatten() }, { status: 400 });
  }
  const body = parsed.data;

  if (callerId && callerId === targetId) {
    if ('role' in body) {
      return Response.json({ error: 'cannot_change_own_role' }, { status: 400 });
    }
    if ('isActive' in body && body.isActive === false) {
      return Response.json({ error: 'cannot_deactivate_self' }, { status: 400 });
    }
  }

  const db = getDb();
  return await db.transaction(async (tx) => {
    const txDb = tx as unknown as NodePgDatabase<typeof schema>;
    // Lock the target row to serialise concurrent admin edits.
    await tx.execute(sql`SELECT id FROM scada_app.users WHERE id = ${targetId} FOR UPDATE`);

    const [before] = await tx
      .select({ role: users.role, isActive: users.isActive })
      .from(users).where(eq(users.id, targetId)).limit(1);
    if (!before) {
      return Response.json({ error: 'not_found' }, { status: 404 });
    }

    if (await wouldRemoveLastAdmin(txDb, targetId, body)) {
      return Response.json({ error: 'would_remove_last_admin' }, { status: 409 });
    }

    let action: AuditAction;
    let details: Record<string, unknown>;
    if ('role' in body) {
      await tx.update(users).set({ role: body.role, updatedAt: new Date() }).where(eq(users.id, targetId));
      action = 'user.role_change';
      details = { before: before.role, after: body.role };
    } else {
      await tx.update(users).set({ isActive: body.isActive, updatedAt: new Date() }).where(eq(users.id, targetId));
      action = 'user.deactivate';
      details = { before: before.isActive, after: body.isActive };
    }
    await logAudit({
      db: txDb, userId: callerId, action,
      resourceType: 'user', resourceId: targetId, details, ipAddress: ip,
    });
    return Response.json({ ok: true });
  });
}
```

- [ ] **Step 5: Run the tests**

Run: `pnpm test tests/integration/users-api.test.ts`
Expected: all PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/admin-guards.ts src/app/api/users/[id]/route.ts tests/integration/users-api.test.ts
git commit -m "Add PATCH /api/users/:id with role/isActive safety rules and last-admin guard"
```

---

## Task 19: Implement `/login` page

**Context:** Server-component shell + small client form. Calls `signIn('credentials', { redirect: false })`, displays generic "Invalid credentials" on failure, then redirects to `next` (validated relative path) on success.

**Files:**
- Create: `src/app/login/page.tsx`, `src/app/login/_components/LoginForm.tsx`

- [ ] **Step 1: Implement the page (server component)**

`src/app/login/page.tsx`:
```tsx
import LoginForm from './_components/LoginForm';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { next, error } = await searchParams;
  return (
    <main className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="w-full max-w-sm rounded-lg bg-white p-6 shadow">
        <h1 className="mb-4 text-lg font-semibold">Sign in</h1>
        <LoginForm next={next ?? '/displays'} initialError={error} />
      </div>
    </main>
  );
}
```

- [ ] **Step 2: Implement the client form**

`src/app/login/_components/LoginForm.tsx`:
```tsx
'use client';

import { useState, useTransition } from 'react';
import { signIn } from 'next-auth/react';
import { useRouter } from 'next/navigation';

function safeNext(raw: string): string {
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/displays';
  return raw;
}

export default function LoginForm({ next, initialError }: { next: string; initialError?: string }) {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>(initialError);
  const [pending, start] = useTransition();

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    start(async () => {
      const res = await signIn('credentials', { username, password, redirect: false });
      if (!res || res.error) { setError('Invalid credentials'); return; }
      router.push(safeNext(next));
      router.refresh();
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <label className="block text-sm">
        <span className="block mb-1">Username</span>
        <input
          name="username" autoComplete="username" required
          value={username} onChange={(e) => setUsername(e.target.value)}
          className="w-full rounded border px-2 py-1"
        />
      </label>
      <label className="block text-sm">
        <span className="block mb-1">Password</span>
        <input
          type="password" name="password" autoComplete="current-password" required
          value={password} onChange={(e) => setPassword(e.target.value)}
          className="w-full rounded border px-2 py-1"
        />
      </label>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded bg-blue-600 px-3 py-1.5 text-white disabled:opacity-50"
      >
        {pending ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}
```

- [ ] **Step 3: Typecheck**

Run: `pnpm typecheck`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/app/login/page.tsx src/app/login/_components/LoginForm.tsx
git commit -m "Add /login page with credentials form"
```

---

## Task 20: Implement AppShell, root layout, and `/displays` placeholder

**Context:** Every authenticated page renders inside the `AppShell` which shows the user badge and sign-out. The `/displays` page is a placeholder for Phase 2.

**Files:**
- Create: `src/components/AppShell.tsx`, `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/displays/page.tsx`

- [ ] **Step 1: Implement `AppShell.tsx`**

```tsx
'use client';
import { signOut } from 'next-auth/react';
import Link from 'next/link';

export default function AppShell({
  user,
  children,
}: {
  user: { name: string; role: 'admin' | 'designer' | 'viewer' };
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-gray-50">
      <header className="flex items-center justify-between border-b bg-white px-4 py-2">
        <div className="font-semibold">SCADA Display</div>
        <nav className="flex items-center gap-4 text-sm">
          <Link href="/displays" className="hover:underline">Displays</Link>
          {user.role === 'admin' && (
            <Link href="/admin/users" className="hover:underline">Admin</Link>
          )}
          <span className="rounded bg-gray-100 px-2 py-0.5 text-xs uppercase">{user.role}</span>
          <span>{user.name}</span>
          <button
            onClick={() => signOut({ callbackUrl: '/login' })}
            className="rounded border px-2 py-0.5 hover:bg-gray-100"
          >
            Sign out
          </button>
        </nav>
      </header>
      <main className="p-4">{children}</main>
    </div>
  );
}
```

- [ ] **Step 2: Implement the root layout**

`src/app/layout.tsx`:
```tsx
import './globals.css';
import { SessionProvider } from 'next-auth/react';

export const metadata = { title: 'SCADA Display' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased text-gray-900">
        <SessionProvider>{children}</SessionProvider>
      </body>
    </html>
  );
}
```

- [ ] **Step 3: Implement `/` redirect**

`src/app/page.tsx`:
```tsx
import { redirect } from 'next/navigation';

export default function RootPage() {
  redirect('/displays');
}
```

- [ ] **Step 4: Implement `/displays` placeholder**

`src/app/displays/page.tsx`:
```tsx
import { auth } from '@/lib/auth';
import AppShell from '@/components/AppShell';

export default async function DisplaysPage() {
  const session = await auth();
  if (!session?.user) return null; // middleware redirects, but TypeScript safety
  return (
    <AppShell user={{ name: session.user.name ?? '', role: session.user.role }}>
      <h1 className="text-xl font-semibold">Displays</h1>
      <p className="mt-2 text-gray-600">
        No displays yet. Display CRUD ships in Phase 2.
      </p>
    </AppShell>
  );
}
```

- [ ] **Step 5: Typecheck**

Run: `pnpm typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/components/AppShell.tsx src/app/layout.tsx src/app/page.tsx src/app/displays/page.tsx
git commit -m "Add AppShell, root layout, and /displays placeholder"
```

---

## Task 21: Implement `/admin/users` page + components

**Context:** RSC list + two small client components for create/edit. Direct DB reads in the RSC (no fetch round-trip).

**Files:**
- Create: `src/app/admin/users/page.tsx`, `src/app/admin/users/_components/CreateUserDialog.tsx`, `src/app/admin/users/_components/UserRow.tsx`, `src/components/ui/Button.tsx`, `src/components/ui/Input.tsx`, `src/components/ui/Card.tsx`

- [ ] **Step 1: Implement the three UI primitives**

`src/components/ui/Button.tsx`:
```tsx
import { type ButtonHTMLAttributes, forwardRef } from 'react';
type Variant = 'primary' | 'secondary' | 'danger';
export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }>(
  function Button({ variant = 'primary', className = '', ...rest }, ref) {
    const styles: Record<Variant, string> = {
      primary: 'bg-blue-600 text-white hover:bg-blue-700',
      secondary: 'border bg-white hover:bg-gray-50',
      danger: 'bg-red-600 text-white hover:bg-red-700',
    };
    return (
      <button
        ref={ref}
        className={`rounded px-3 py-1.5 text-sm disabled:opacity-50 ${styles[variant]} ${className}`}
        {...rest}
      />
    );
  },
);
```

`src/components/ui/Input.tsx`:
```tsx
import { forwardRef, InputHTMLAttributes } from 'react';
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className = '', ...rest }, ref) {
    return <input ref={ref} className={`w-full rounded border px-2 py-1 text-sm ${className}`} {...rest} />;
  },
);
```

`src/components/ui/Card.tsx`:
```tsx
export function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-lg border bg-white p-4 shadow-sm ${className}`}>{children}</div>;
}
```

- [ ] **Step 2: Implement `CreateUserDialog.tsx`**

```tsx
'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';

export default function CreateUserDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ username: '', email: '', password: '', role: 'viewer', displayName: '' });
  const [error, setError] = useState<string | undefined>();
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true); setError(undefined);
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (res.status === 409) { setError('Username or email already taken'); return; }
      if (res.status === 400) {
        const body = await res.json();
        setError(`Invalid: ${Object.keys(body.issues?.fieldErrors ?? {}).join(', ') || 'check inputs'}`);
        return;
      }
      if (!res.ok) { setError('Server error'); return; }
      setOpen(false);
      setForm({ username: '', email: '', password: '', role: 'viewer', displayName: '' });
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  if (!open) return <Button onClick={() => setOpen(true)}>Create user</Button>;
  return (
    <form onSubmit={submit} className="grid w-full max-w-md gap-2 rounded border bg-white p-3">
      <h2 className="font-semibold">New user</h2>
      <Input placeholder="username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required />
      <Input placeholder="email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
      <Input placeholder="display name (optional)" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
      <Input placeholder="password (min 8 chars)" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
      <select
        className="rounded border px-2 py-1 text-sm"
        value={form.role}
        onChange={(e) => setForm({ ...form, role: e.target.value })}
      >
        <option value="viewer">viewer</option>
        <option value="designer">designer</option>
        <option value="admin">admin</option>
      </select>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={() => setOpen(false)} disabled={pending}>Cancel</Button>
        <Button type="submit" disabled={pending}>{pending ? 'Creating…' : 'Create'}</Button>
      </div>
    </form>
  );
}
```

- [ ] **Step 3: Implement `UserRow.tsx`**

```tsx
'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';

type Role = 'admin' | 'designer' | 'viewer';

export default function UserRow({ user }: {
  user: { id: string; username: string; email: string; role: Role; isActive: boolean; lastLogin: string | null };
}) {
  const router = useRouter();
  const [role, setRole] = useState<Role>(user.role);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function changeRole(next: Role) {
    setPending(true); setError(undefined);
    try {
      const res = await fetch(`/api/users/${user.id}`, {
        method: 'PATCH', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ role: next }),
      });
      if (res.status === 409) { setError('Cannot remove the last admin'); setRole(user.role); return; }
      if (res.status === 400) { setError('Cannot change your own role'); setRole(user.role); return; }
      if (!res.ok) { setError('Server error'); setRole(user.role); return; }
      router.refresh();
    } finally { setPending(false); }
  }

  async function toggleActive() {
    setPending(true); setError(undefined);
    try {
      const res = await fetch(`/api/users/${user.id}`, {
        method: 'PATCH', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ isActive: !user.isActive }),
      });
      if (res.status === 409) { setError('Cannot remove the last admin'); return; }
      if (res.status === 400) { setError('Cannot deactivate yourself'); return; }
      if (!res.ok) { setError('Server error'); return; }
      router.refresh();
    } finally { setPending(false); }
  }

  return (
    <tr className="border-t">
      <td className="px-2 py-1">{user.username}</td>
      <td className="px-2 py-1 text-gray-600">{user.email}</td>
      <td className="px-2 py-1">
        <select
          value={role}
          onChange={(e) => { const v = e.target.value as Role; setRole(v); changeRole(v); }}
          disabled={pending}
          className="rounded border px-1 py-0.5 text-sm"
        >
          <option value="viewer">viewer</option>
          <option value="designer">designer</option>
          <option value="admin">admin</option>
        </select>
      </td>
      <td className="px-2 py-1">{user.isActive ? 'active' : 'inactive'}</td>
      <td className="px-2 py-1 text-xs text-gray-500">{user.lastLogin ?? '—'}</td>
      <td className="px-2 py-1 text-right">
        <Button variant={user.isActive ? 'danger' : 'primary'} onClick={toggleActive} disabled={pending}>
          {user.isActive ? 'Deactivate' : 'Reactivate'}
        </Button>
        {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      </td>
    </tr>
  );
}
```

- [ ] **Step 4: Implement the page (RSC)**

```tsx
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { users } from '@/lib/db/schema';
import { desc } from 'drizzle-orm';
import AppShell from '@/components/AppShell';
import CreateUserDialog from './_components/CreateUserDialog';
import UserRow from './_components/UserRow';

export default async function AdminUsersPage() {
  const session = await auth();
  if (!session?.user) return null;
  const rows = await getDb()
    .select({
      id: users.id, username: users.username, email: users.email,
      role: users.role, isActive: users.isActive, lastLogin: users.lastLogin,
    })
    .from(users)
    .orderBy(desc(users.createdAt));

  return (
    <AppShell user={{ name: session.user.name ?? '', role: session.user.role }}>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Users</h1>
        <CreateUserDialog />
      </div>
      <table className="w-full border-collapse text-sm">
        <thead className="bg-gray-100 text-left">
          <tr>
            <th className="px-2 py-1">Username</th>
            <th className="px-2 py-1">Email</th>
            <th className="px-2 py-1">Role</th>
            <th className="px-2 py-1">Status</th>
            <th className="px-2 py-1">Last login</th>
            <th className="px-2 py-1"></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((u) => (
            <UserRow
              key={u.id}
              user={{
                id: u.id, username: u.username, email: u.email, role: u.role,
                isActive: u.isActive, lastLogin: u.lastLogin ? new Date(u.lastLogin).toISOString() : null,
              }}
            />
          ))}
        </tbody>
      </table>
    </AppShell>
  );
}
```

- [ ] **Step 5: Typecheck**

Run: `pnpm typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/components/ui/ src/app/admin/users/
git commit -m "Add /admin/users page with create + edit components"
```

---

## Task 22: Implement custom `server.ts` (Next.js + Socket.io with auth)

**Context:** PM2 runs the compiled `dist/server.js`. The server attaches Socket.io at `/api/realtime`, validates the NextAuth JWT cookie on every connection, and refuses anonymous sockets. There are no event handlers yet — Phase 3 adds them.

**Files:**
- Create: `server.ts`, `tests/integration/socket-auth.test.ts`, `tests/helpers/server.ts`

- [ ] **Step 1: Write the failing integration tests**

`tests/helpers/server.ts`:
```ts
import { createServer, type Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { getToken } from 'next-auth/jwt';
import type { AddressInfo } from 'node:net';

export async function startSocketServer(port = 0): Promise<{ http: HttpServer; url: string; close: () => Promise<void> }> {
  const http = createServer();
  const io = new Server(http, { path: '/api/realtime', cors: { origin: false } });
  io.use(async (socket, nextFn) => {
    const cookieHeader = socket.handshake.headers.cookie ?? '';
    const token = await getToken({
      req: { headers: { cookie: cookieHeader } } as unknown as Request,
      secret: process.env.NEXTAUTH_SECRET!,
    });
    if (!token?.uid) return nextFn(new Error('unauthorized'));
    nextFn();
  });
  io.on('connection', (s) => s.on('disconnect', () => {}));
  await new Promise<void>((r) => http.listen(port, r));
  const addr = http.address() as AddressInfo;
  const url = `http://127.0.0.1:${addr.port}`;
  return {
    http, url,
    close: async () => { io.close(); await new Promise<void>((r) => http.close(() => r())); },
  };
}
```

`tests/integration/socket-auth.test.ts`:
```ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { io as ioClient } from 'socket.io-client';
import { encode } from 'next-auth/jwt';
import { startSocketServer } from '../helpers/server';

const SECRET = 'a'.repeat(48);
process.env.NEXTAUTH_SECRET = SECRET;

let ctx: Awaited<ReturnType<typeof startSocketServer>>;

beforeAll(async () => { ctx = await startSocketServer(); });
afterAll(async () => { await ctx.close(); });

describe('socket auth', () => {
  it('rejects connection without a session cookie', async () => {
    await new Promise<void>((resolve, reject) => {
      const s = ioClient(ctx.url, { path: '/api/realtime', reconnection: false, transports: ['websocket'] });
      s.on('connect', () => { s.disconnect(); reject(new Error('should not connect')); });
      s.on('connect_error', (err) => { expect(err.message).toContain('unauthorized'); s.disconnect(); resolve(); });
    });
  });

  it('accepts connection with a valid NextAuth JWT cookie', async () => {
    const jwt = await encode({
      token: { uid: 'user-1', role: 'viewer' },
      secret: SECRET,
      salt: 'authjs.session-token',
    });
    await new Promise<void>((resolve, reject) => {
      const s = ioClient(ctx.url, {
        path: '/api/realtime', reconnection: false, transports: ['websocket'],
        extraHeaders: { cookie: `authjs.session-token=${jwt}` },
      });
      s.on('connect', () => { s.disconnect(); resolve(); });
      s.on('connect_error', (err) => reject(err));
    });
  });
});
```

NOTE: `getToken({ salt })` and the cookie name must match NextAuth v5 defaults. NextAuth v5 uses `authjs.session-token` (not `next-auth.session-token`). If the cookie name in `lib/auth.ts` was set explicitly to `next-auth.session-token` for backwards compatibility, change this test to use that name, OR drop the explicit `cookies.sessionToken.name` from `auth.ts` so both use the v5 default. Easiest: drop the explicit `cookies.sessionToken.name` override from Task 12's `auth.ts` and let v5 defaults apply. Update Task 12 accordingly if not yet done.

- [ ] **Step 2: Run, expect failure**

Run: `pnpm test tests/integration/socket-auth.test.ts`
Expected: FAIL (helpers reference modules that exist but the production `server.ts` does not yet).

- [ ] **Step 3: Implement `server.ts`** (the production entrypoint)

```ts
import { createServer } from 'node:http';
import next from 'next';
import { Server } from 'socket.io';
import { getToken } from 'next-auth/jwt';
import { loadEnv, env } from './src/lib/env';
import { logger } from './src/lib/logger';
import { getDb } from './src/lib/db/client';
import { bootstrapDefaultAdmin } from './src/lib/db/bootstrap';

async function main() {
  loadEnv();
  const e = env();
  await bootstrapDefaultAdmin(getDb());

  const app = next({ dev: e.NODE_ENV !== 'production' });
  await app.prepare();
  const handle = app.getRequestHandler();
  const http = createServer((req, res) => handle(req, res));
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

process.on('unhandledRejection', (err) => { logger.error({ err }, 'unhandledRejection'); process.exit(1); });
process.on('uncaughtException', (err) => { logger.error({ err }, 'uncaughtException'); process.exit(1); });

main().catch((err) => { logger.error({ err: err.message, stack: err.stack }, 'startup failed'); process.exit(1); });
```

- [ ] **Step 4: Run the socket tests**

Run: `pnpm test tests/integration/socket-auth.test.ts`
Expected: PASS (2/2). If a salt or cookie-name mismatch causes the second test to fail, audit NextAuth v5 defaults (`authjs.session-token` in dev, `__Secure-authjs.session-token` in prod) and align test cookie + server JWT salt.

- [ ] **Step 5: Commit**

```bash
git add server.ts tests/helpers/server.ts tests/integration/socket-auth.test.ts
git commit -m "Add custom server with Socket.io auth handshake"
```

---

## Task 23: Add `tsconfig.server.json` and build pipeline

**Context:** A second TS project compiles `server.ts` (and its server-only imports) to `dist/`. Next.js builds the rest. PM2 runs `dist/server.js`.

**Files:**
- Create: `tsconfig.server.json`

- [ ] **Step 1: Create `tsconfig.server.json`**

```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": {
    "module": "esnext",
    "moduleResolution": "bundler",
    "noEmit": false,
    "outDir": "./dist",
    "rootDir": ".",
    "incremental": false,
    "isolatedModules": false,
    "plugins": [],
    "jsx": "preserve",
    "allowImportingTsExtensions": false
  },
  "include": ["server.ts", "src/lib/**/*"],
  "exclude": ["src/app/**", "src/components/**", "tests/**", "node_modules", ".next", "dist"]
}
```

- [ ] **Step 2: Run the full build**

Run: `pnpm build`
Expected: `next build` succeeds; `tsc -p tsconfig.server.json` produces `dist/server.js` + `dist/src/lib/...`.

- [ ] **Step 3: Smoke-run the compiled server in dev**

```bash
DATABASE_URL=postgres://scada_app_user:CHANGE_ME@localhost:5432/scada_display \
NEXTAUTH_SECRET=$(node -e "console.log('a'.repeat(48))") \
NEXTAUTH_URL=http://localhost:3000 \
ADMIN_PASSWORD=longenoughpassword \
node dist/server.js
```
Expected: with a running Postgres + completed `pnpm migrate`, log line `scada-display listening`. `curl http://localhost:3000/api/health` → 200. `Ctrl+C` to stop.

(If you don't have Postgres handy, skip this manual smoke and rely on integration tests for now.)

- [ ] **Step 4: Commit**

```bash
git add tsconfig.server.json
git commit -m "Add server-side tsconfig for dist/ build"
```

---

## Task 24: Add `ecosystem.config.cjs`, `.env.example`, and final docs

**Context:** Operational artifacts. Operators read this to deploy.

**Files:**
- Create: `ecosystem.config.cjs`, `.env.example`
- Modify: `db/README.md` (add a "Deploy" section)

- [ ] **Step 1: Create `ecosystem.config.cjs`**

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

- [ ] **Step 2: Create `.env.example`**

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

- [ ] **Step 3: Append a Deploy section to `db/README.md`**

```markdown

## Deploy (Phase 1)

After `init.sql` has been run once and `.env` is populated:

    git pull
    pnpm install --frozen-lockfile
    pnpm build
    pnpm migrate
    pm2 startOrReload ecosystem.config.cjs
    pm2 logs scada-display --lines 50

Health check:

    curl -fsS http://localhost:3000/api/health | jq .
```

- [ ] **Step 4: Commit**

```bash
git add ecosystem.config.cjs .env.example db/README.md
git commit -m "Add PM2 ecosystem config, .env.example, deploy docs"
```

---

## Task 25: Acceptance walkthrough

**Context:** Verify the spec's acceptance checklist on a clean working tree. Document any deviations.

- [ ] **Step 1: Ensure prerequisites are met**

Have an empty PostgreSQL instance available (locally or remote). Run `psql -f db/init.sql` (after editing the password) and put the same password in `.env`.

- [ ] **Step 2: Run the migration**

```bash
pnpm install --frozen-lockfile
pnpm migrate
```
Expected: completes; tables `users`, `sessions`, `audit_log` are present in `scada_app`.

Run: `psql -d scada_display -c "\dt scada_app.*"`
Expected output contains all three tables.

- [ ] **Step 3: Build and start the server**

```bash
pnpm build
pm2 start ecosystem.config.cjs
pm2 logs scada-display --lines 50 --nostream
```
Expected: log line `bootstrap created default admin` followed by `scada-display listening`.

- [ ] **Step 4: Hit /api/health**

Run: `curl -fsS http://localhost:3000/api/health`
Expected: 200 with `{"status":"ok","db":"ok",...}`.

- [ ] **Step 5: Browser flow as admin**

Open `http://localhost:3000/login`. Sign in as `admin` / `<ADMIN_PASSWORD>`. Land on `/displays` placeholder. Nav shows "Admin" link. `/admin/users` lists one user.

- [ ] **Step 6: Create a designer + viewer; check role enforcement**

From `/admin/users`, create `alice` (designer) and `bob` (viewer). Sign out. Sign in as `alice`. `/admin/users` returns 403; nav does not show "Admin". Sign out. Sign in as `bob`. Same.

- [ ] **Step 7: Verify middleware `/edit` rule via curl**

With the dev tools' session cookie for `bob`, run:
```bash
curl -sI http://localhost:3000/displays/x/edit -H "cookie: $BOB_COOKIE"
```
Expected: `302` (or `307`) with `Location: /displays/x` then 404. With Alice or admin: 404 directly (no redirect).

- [ ] **Step 8: Try to deactivate the default admin**

As admin, on `/admin/users`, click "Deactivate" on the admin row.
Expected: error "Cannot remove the last admin" (HTTP 409).

- [ ] **Step 9: Run the full test suite**

```bash
pnpm test
pnpm lint
pnpm typecheck
```
Expected: all green.

- [ ] **Step 10: Inspect the audit log**

```bash
psql -d scada_display -c "SELECT action, resource_type FROM scada_app.audit_log ORDER BY created_at"
```
Expected: rows for `login.success` (at least once), `user.create` (at least twice — alice, bob), and (if you tested wrong password) `login.failure`.

- [ ] **Step 11: Tag the milestone**

```bash
git tag -a phase-1-complete -m "Phase 1: project skeleton + auth"
```

- [ ] **Step 12: Final commit (only if any docs were updated during the walkthrough)**

If walkthrough turned up small README or env-doc tweaks:
```bash
git add db/README.md .env.example
git commit -m "Phase 1 acceptance walkthrough notes"
```

If nothing changed, skip the commit; Phase 1 is done.

---

## Self-review notes (kept here for the implementer)

- Every task ends in a commit; no task leaves the tree red.
- Tests are integration-heavy (real local Postgres) because the spec calls out: don't mock DB calls.
- `tasks 6–10` build pure modules that everything else depends on. Implement them in order.
- `tasks 12–15` chain on each other: auth → handlers → rate limit → middleware. Don't reorder.
- The `wouldRemoveLastAdmin` helper lives in `src/lib/admin-guards.ts`, separate from `route.ts`. This is required because Next.js App Router route files may only export HTTP method handlers (and a small set of special names like `dynamic`, `runtime`) — non-handler exports trigger a Next.js error. The separation also gives the safety rule a directly testable seam without a multi-caller HTTP race.
- The `cookies.sessionToken.name` override in Task 12 may conflict with the NextAuth v5 default `authjs.session-token` used by the socket test in Task 22. Pick one and align both. The simplest fix is to delete the explicit `cookies` block from `auth.ts` and let v5 defaults apply; that is what the Task 22 test expects.
- The Helmet equivalent is implemented as `headers()` in `next.config.ts` (Task 1). No separate `helmet` npm dependency.
- Tests require a running Postgres at `TEST_DATABASE_URL` (default: `postgres://scada_app_user:scada_local_dev@localhost:5432/scada_test`). Run `db/init.sql` and `pnpm migrate` once before running the suite.
