# Phase 3 — Tag Placement + Basic Data Binding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Designers place data tags on a canvas, bind them to process-database queries, and operators see live numeric values with threshold coloring.

**Architecture:** Tags are stored in a new `tags` table (separate from `display_elements`), rendered as React Flow `TagNode` custom nodes mixed into the existing `nodes` state (skipped by the canvas save hook), and updated in real time via Socket.io from a server-side `BatchDbPoller`. Data source connection configs (encrypted at rest) are admin-managed and used by the poller to open per-data-source `pg.Pool` instances.

**Tech Stack:** Drizzle ORM (schema + migration), Node.js `crypto` (AES-256-GCM), `pg` pools, `mathjs` (transform expressions), Socket.io server + client, React Flow custom node, Vitest integration tests.

**Spec:** `docs/superpowers/specs/2026-05-27-phase3-tag-placement-binding-design.md`

---

## File Map

| File | Action | Purpose |
|------|--------|---------|
| `src/lib/db/schema.ts` | Modify | Add `dataSources`, `tags`, `tagBindings` Drizzle tables |
| `drizzle/0004_*.sql` | Generate | Migration for new tables |
| `tests/helpers/db.ts` | Modify | Add new tables to `truncateAll` |
| `tests/integration/migrations.test.ts` | Modify | Assert new tables exist |
| `src/lib/env.ts` | Modify | Add `DATA_SOURCE_SECRET` validation |
| `tests/setup.ts` | Modify | Set `DATA_SOURCE_SECRET` in test env |
| `src/lib/crypto.ts` | Create | AES-256-GCM encrypt/decrypt |
| `tests/unit/crypto.test.ts` | Create | Round-trip + tamper tests |
| `src/lib/data-source-manager.ts` | Create | Lazy `pg.Pool` per data source |
| `tests/unit/data-source-manager.test.ts` | Create | Pool creation + test connection |
| `src/app/api/admin/data-sources/route.ts` | Create | GET list, POST create |
| `src/app/api/admin/data-sources/[id]/route.ts` | Create | GET, PUT, DELETE |
| `src/app/api/admin/data-sources/[id]/test/route.ts` | Create | Test connection endpoint |
| `tests/integration/data-sources-api.test.ts` | Create | API integration tests |
| `src/app/api/displays/[id]/tags/route.ts` | Create | GET list, POST create |
| `src/app/api/tags/[id]/route.ts` | Create | PUT update, DELETE |
| `src/app/api/tags/[id]/binding/route.ts` | Create | PUT set/replace binding |
| `src/app/api/tags/[id]/test/route.ts` | Create | POST test binding query |
| `src/app/api/displays/[id]/route.ts` | Modify | Include `tags` in GET response |
| `tests/integration/tags-api.test.ts` | Create | Tag API integration tests |
| `src/lib/canvas/db-to-flow.ts` | Modify | Add `dbTagToNode`, `TagNodeData` |
| `src/app/displays/[slug]/canvas/nodes/TagNode.tsx` | Create | TagNode React Flow component |
| `src/app/displays/[slug]/canvas/EditorToolbar.tsx` | Modify | Add `'tag'` to `ActiveTool` |
| `src/app/displays/[slug]/canvas/useCanvasSave.ts` | Modify | Skip nodes with `type === 'tag'` |
| `src/app/displays/[slug]/canvas/DiagramCanvas.tsx` | Modify | Load tags, place tag tool, drag-save, Socket.io |
| `src/app/displays/[slug]/canvas/PropertyPanel.tsx` | Modify | Tag config section |
| `src/app/admin/data-sources/page.tsx` | Create | Admin data sources list page |
| `src/app/admin/data-sources/_components/DataSourceDialog.tsx` | Create | Create/edit dialog |
| `src/lib/batch-db-poller.ts` | Create | BatchDbPoller class |
| `tests/unit/batch-db-poller.test.ts` | Create | Grouping + poll logic |
| `server.ts` | Modify | Wire DataSourceManager + BatchDbPoller + Socket.io subscribe/unsubscribe |

---

## Task 1: DB Schema + Migration + Test Infrastructure

**Files:**
- Modify: `src/lib/db/schema.ts`
- Generate: `drizzle/0004_*.sql`
- Modify: `tests/helpers/db.ts`
- Modify: `tests/integration/migrations.test.ts`

- [ ] **Step 1: Install mathjs**

```bash
pnpm add mathjs
pnpm add -D @types/mathjs
```

- [ ] **Step 2: Add tables to schema.ts**

Add after the `displayConnectors` block (before the type exports):

```ts
export const dataSources = scadaApp.table('data_sources', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 255 }).notNull(),
  host: varchar('host', { length: 255 }).notNull(),
  port: integer('port').notNull().default(5432),
  database: varchar('database', { length: 255 }).notNull(),
  schema: varchar('schema', { length: 255 }).notNull().default('public'),
  username: varchar('username', { length: 255 }).notNull(),
  passwordEnc: text('password_enc').notNull(),
  sslMode: varchar('ssl_mode', { length: 20 }).notNull().default('require'),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tags = scadaApp.table('tags', {
  id: uuid('id').primaryKey().defaultRandom(),
  displayId: uuid('display_id')
    .references(() => displays.id, { onDelete: 'cascade' })
    .notNull(),
  label: varchar('label', { length: 255 }).notNull(),
  x: real('x').notNull(),
  y: real('y').notNull(),
  unit: varchar('unit', { length: 50 }),
  decimalPlaces: integer('decimal_places').notNull().default(1),
  thresholds: jsonb('thresholds').notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tagBindings = scadaApp.table('tag_bindings', {
  id: uuid('id').primaryKey().defaultRandom(),
  tagId: uuid('tag_id')
    .unique()
    .references(() => tags.id, { onDelete: 'cascade' })
    .notNull(),
  dataSourceId: uuid('data_source_id')
    .references(() => dataSources.id, { onDelete: 'restrict' })
    .notNull(),
  queryBuilder: jsonb('query_builder').notNull(),
  pollInterval: integer('poll_interval').notNull().default(5),
  transform: jsonb('transform'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type DataSource = typeof dataSources.$inferSelect;
export type NewDataSource = typeof dataSources.$inferInsert;
export type Tag = typeof tags.$inferSelect;
export type NewTag = typeof tags.$inferInsert;
export type TagBinding = typeof tagBindings.$inferSelect;
export type NewTagBinding = typeof tagBindings.$inferInsert;
```

- [ ] **Step 3: Generate the migration**

```bash
pnpm migrate:generate
```

Expected: a new file `drizzle/0004_<name>.sql` appears with CREATE TABLE for `data_sources`, `tags`, `tag_bindings`.

- [ ] **Step 4: Update truncateAll in tests/helpers/db.ts**

Replace the existing `truncateAll` function body:

```ts
export async function truncateAll(p: PoolInstance) {
  await p.query(`
    TRUNCATE TABLE scada_app.tag_bindings,
                   scada_app.tags,
                   scada_app.data_sources,
                   scada_app.display_connectors,
                   scada_app.display_elements,
                   scada_app.display_uploads,
                   scada_app.display_layers,
                   scada_app.displays,
                   scada_app.audit_log,
                   scada_app.sessions,
                   scada_app.users
    RESTART IDENTITY CASCADE
  `);
}
```

- [ ] **Step 5: Update migrations.test.ts to expect new tables**

Replace the `expect(names).toEqual([...])` assertion:

```ts
expect(names).toEqual([
  'audit_log',
  'data_sources',
  'display_connectors',
  'display_elements',
  'display_layers',
  'display_uploads',
  'displays',
  'sessions',
  'tag_bindings',
  'tags',
  'users',
]);
```

- [ ] **Step 6: Run migrations test**

```bash
pnpm test tests/integration/migrations.test.ts
```

Expected: PASS — all three new tables appear in the list.

- [ ] **Step 7: Commit**

```bash
git add src/lib/db/schema.ts drizzle/ tests/helpers/db.ts tests/integration/migrations.test.ts package.json pnpm-lock.yaml
git commit -m "feat: add data_sources, tags, tag_bindings schema + migration"
```

---

## Task 2: DATA_SOURCE_SECRET Env + crypto.ts

**Files:**
- Modify: `src/lib/env.ts`
- Modify: `tests/setup.ts`
- Create: `src/lib/crypto.ts`
- Create: `tests/unit/crypto.test.ts`
- Modify: `tests/unit/env.test.ts`

- [ ] **Step 1: Write failing env test**

Add to `tests/unit/env.test.ts` inside the `describe('loadEnv', ...)` block:

```ts
it('throws when DATA_SOURCE_SECRET is missing', () => {
  process.env.DATABASE_URL = 'postgres://u:p@h:5432/d';
  process.env.NEXTAUTH_SECRET = 'a'.repeat(48);
  process.env.NEXTAUTH_URL = 'http://localhost:3000';
  delete process.env.DATA_SOURCE_SECRET;
  expect(() => loadEnv()).toThrow(/DATA_SOURCE_SECRET/);
});

it('throws when DATA_SOURCE_SECRET decodes to fewer than 32 bytes', () => {
  process.env.DATABASE_URL = 'postgres://u:p@h:5432/d';
  process.env.NEXTAUTH_SECRET = 'a'.repeat(48);
  process.env.NEXTAUTH_URL = 'http://localhost:3000';
  // 10 bytes base64-encoded
  process.env.DATA_SOURCE_SECRET = Buffer.from('a'.repeat(10)).toString('base64');
  expect(() => loadEnv()).toThrow(/DATA_SOURCE_SECRET/);
});
```

- [ ] **Step 2: Run to verify failure**

```bash
pnpm test tests/unit/env.test.ts
```

Expected: FAIL — `DATA_SOURCE_SECRET` not yet validated.

- [ ] **Step 3: Add DATA_SOURCE_SECRET to env.ts**

In `src/lib/env.ts`, add to the `Schema` object:

```ts
DATA_SOURCE_SECRET: z
  .string()
  .refine(
    (v) => Buffer.from(v, 'base64').length >= 32,
    'DATA_SOURCE_SECRET must decode to at least 32 bytes',
  ),
```

- [ ] **Step 4: Add DATA_SOURCE_SECRET to tests/setup.ts**

Add after the existing `process.env.LOG_LEVEL` line:

```ts
process.env.DATA_SOURCE_SECRET =
  process.env.DATA_SOURCE_SECRET ??
  Buffer.from('a'.repeat(32)).toString('base64');
```

- [ ] **Step 5: Run env test to verify pass**

```bash
pnpm test tests/unit/env.test.ts
```

Expected: PASS.

- [ ] **Step 6: Write failing crypto tests**

Create `tests/unit/crypto.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';

const ORIG = { ...process.env };

beforeEach(() => {
  process.env = { ...ORIG };
  process.env.DATA_SOURCE_SECRET = Buffer.from('a'.repeat(32)).toString('base64');
});

describe('encrypt / decrypt', () => {
  it('round-trips a plaintext string', async () => {
    const { encrypt, decrypt } = await import('@/lib/crypto');
    const ct = encrypt('s3cr3t-password');
    expect(ct).not.toBe('s3cr3t-password');
    expect(decrypt(ct)).toBe('s3cr3t-password');
  });

  it('produces different ciphertext each call (random IV)', async () => {
    const { encrypt } = await import('@/lib/crypto');
    const ct1 = encrypt('same');
    const ct2 = encrypt('same');
    expect(ct1).not.toBe(ct2);
  });

  it('throws on tampered ciphertext', async () => {
    const { encrypt, decrypt } = await import('@/lib/crypto');
    const parts = encrypt('hello').split('.');
    parts[2] = Buffer.from('tampered').toString('base64');
    expect(() => decrypt(parts.join('.'))).toThrow();
  });

  it('throws on invalid format', async () => {
    const { decrypt } = await import('@/lib/crypto');
    expect(() => decrypt('notvalid')).toThrow('invalid ciphertext format');
  });
});
```

- [ ] **Step 7: Run to verify failure**

```bash
pnpm test tests/unit/crypto.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 8: Create src/lib/crypto.ts**

```ts
import crypto from 'node:crypto';
import { env } from './env';

const ALGO = 'aes-256-gcm' as const;

function key(): Buffer {
  return Buffer.from(env().DATA_SOURCE_SECRET, 'base64').subarray(0, 32);
}

export function encrypt(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, key(), iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, ct].map((b) => b.toString('base64')).join('.');
}

export function decrypt(stored: string): string {
  const parts = stored.split('.');
  if (parts.length !== 3) throw new Error('invalid ciphertext format');
  const [iv, tag, ct] = parts.map((s) => Buffer.from(s, 'base64'));
  const decipher = crypto.createDecipheriv(ALGO, key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
}
```

- [ ] **Step 9: Run crypto test to verify pass**

```bash
pnpm test tests/unit/crypto.test.ts
```

Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add src/lib/env.ts src/lib/crypto.ts tests/setup.ts tests/unit/crypto.test.ts tests/unit/env.test.ts
git commit -m "feat: add DATA_SOURCE_SECRET env + AES-256-GCM crypto module"
```

---

## Task 3: DataSourceManager

**Files:**
- Create: `src/lib/data-source-manager.ts`
- Create: `tests/unit/data-source-manager.test.ts`

- [ ] **Step 1: Write failing tests**

Create `tests/unit/data-source-manager.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock pg before importing the module under test
vi.mock('pg', () => {
  const mockClient = {
    query: vi.fn().mockResolvedValue({ rows: [] }),
    release: vi.fn(),
  };
  const MockPool = vi.fn().mockImplementation(() => ({
    connect: vi.fn().mockResolvedValue(mockClient),
    end: vi.fn().mockResolvedValue(undefined),
    _mockClient: mockClient,
  }));
  return { default: { Pool: MockPool } };
});

vi.mock('@/lib/db/client', () => ({ getDb: vi.fn() }));
vi.mock('@/lib/crypto', () => ({ decrypt: vi.fn().mockReturnValue('plaintext-pw') }));

import pg from 'pg';

const { Pool: MockPool } = pg as unknown as { Pool: ReturnType<typeof vi.fn> };

beforeEach(() => {
  vi.clearAllMocks();
});

describe('DataSourceManager', () => {
  it('createPool builds a Pool with decrypted credentials', async () => {
    const { getDb } = await import('@/lib/db/client');
    vi.mocked(getDb).mockReturnValue({
      select: vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([{
              id: 'ds-1',
              host: 'db.example.com',
              port: 5432,
              database: 'process_db',
              schema: 'public',
              username: 'reader',
              passwordEnc: 'encrypted',
              sslMode: 'require',
            }]),
          }),
        }),
      }),
    } as any);

    const { DataSourceManager } = await import('@/lib/data-source-manager');
    const mgr = new DataSourceManager();
    await mgr.getPool('ds-1');

    expect(MockPool).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'db.example.com',
        port: 5432,
        database: 'process_db',
        user: 'reader',
        password: 'plaintext-pw',
      }),
    );
  });

  it('returns the same pool on second call (cached)', async () => {
    const { getDb } = await import('@/lib/db/client');
    vi.mocked(getDb).mockReturnValue({
      select: vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([{
              id: 'ds-2', host: 'h', port: 5432, database: 'd',
              schema: 'public', username: 'u', passwordEnc: 'enc', sslMode: 'disable',
            }]),
          }),
        }),
      }),
    } as any);

    const { DataSourceManager } = await import('@/lib/data-source-manager');
    const mgr = new DataSourceManager();
    const p1 = await mgr.getPool('ds-2');
    const p2 = await mgr.getPool('ds-2');
    expect(p1).toBe(p2);
    expect(MockPool).toHaveBeenCalledTimes(1);
  });

  it('testConnection runs a read-only probe and ends the pool', async () => {
    const { getDb } = await import('@/lib/db/client');
    vi.mocked(getDb).mockReturnValue({
      select: vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([{
              id: 'ds-3', host: 'h', port: 5432, database: 'd',
              schema: 'public', username: 'u', passwordEnc: 'enc', sslMode: 'require',
            }]),
          }),
        }),
      }),
    } as any);

    const { DataSourceManager } = await import('@/lib/data-source-manager');
    const mgr = new DataSourceManager();
    await mgr.testConnection('ds-3');

    const instance = MockPool.mock.results[0].value;
    const client = await instance.connect();
    expect(client.query).toHaveBeenCalledWith('BEGIN READ ONLY');
    expect(client.query).toHaveBeenCalledWith('SELECT 1');
    expect(instance.end).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run to verify failure**

```bash
pnpm test tests/unit/data-source-manager.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 3: Create src/lib/data-source-manager.ts**

```ts
import pg from 'pg';
import { eq } from 'drizzle-orm';
import { getDb } from './db/client';
import { dataSources } from './db/schema';
import { decrypt } from './crypto';

const { Pool } = pg;
const IDLE_TIMEOUT_MS = 5 * 60 * 1000;

export class DataSourceManager {
  private pools = new Map<string, InstanceType<typeof Pool>>();
  private idleTimers = new Map<string, ReturnType<typeof setTimeout>>();

  async getPool(dataSourceId: string): Promise<InstanceType<typeof Pool>> {
    if (this.pools.has(dataSourceId)) {
      this.resetIdle(dataSourceId);
      return this.pools.get(dataSourceId)!;
    }
    const config = await this.loadConfig(dataSourceId);
    const pool = this.buildPool(config);
    this.pools.set(dataSourceId, pool);
    this.resetIdle(dataSourceId);
    return pool;
  }

  async testConnection(dataSourceId: string): Promise<void> {
    const config = await this.loadConfig(dataSourceId);
    const pool = this.buildPool(config);
    const client = await pool.connect();
    try {
      await client.query('BEGIN READ ONLY');
      await client.query('SELECT 1');
      await client.query('ROLLBACK');
    } finally {
      client.release();
      await pool.end();
    }
  }

  destroyPool(dataSourceId: string): void {
    this.pools.get(dataSourceId)?.end().catch(() => {});
    this.pools.delete(dataSourceId);
    const t = this.idleTimers.get(dataSourceId);
    if (t) { clearTimeout(t); this.idleTimers.delete(dataSourceId); }
  }

  private async loadConfig(dataSourceId: string) {
    const db = getDb();
    const [ds] = await db
      .select()
      .from(dataSources)
      .where(eq(dataSources.id, dataSourceId))
      .limit(1);
    if (!ds) throw new Error(`data source not found: ${dataSourceId}`);
    return {
      host: ds.host,
      port: ds.port,
      database: ds.database,
      user: ds.username,
      password: decrypt(ds.passwordEnc),
      ssl: ds.sslMode === 'disable' ? false : { rejectUnauthorized: ds.sslMode === 'verify-full' },
    };
  }

  private buildPool(config: {
    host: string;
    port: number;
    database: string;
    user: string;
    password: string;
    ssl: boolean | { rejectUnauthorized: boolean };
  }) {
    return new Pool({ ...config, max: 5, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000 });
  }

  private resetIdle(dataSourceId: string): void {
    const t = this.idleTimers.get(dataSourceId);
    if (t) clearTimeout(t);
    this.idleTimers.set(
      dataSourceId,
      setTimeout(() => this.destroyPool(dataSourceId), IDLE_TIMEOUT_MS),
    );
  }
}

export const dataSourceManager = new DataSourceManager();
```

- [ ] **Step 4: Run test to verify pass**

```bash
pnpm test tests/unit/data-source-manager.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/data-source-manager.ts tests/unit/data-source-manager.test.ts
git commit -m "feat: add DataSourceManager with lazy pg.Pool per data source"
```

---

## Task 4: Data Sources API

**Files:**
- Create: `src/app/api/admin/data-sources/route.ts`
- Create: `src/app/api/admin/data-sources/[id]/route.ts`
- Create: `src/app/api/admin/data-sources/[id]/test/route.ts`
- Create: `tests/integration/data-sources-api.test.ts`

- [ ] **Step 1: Write failing integration tests**

Create `tests/integration/data-sources-api.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { startTestDb } from '../helpers/db';
import { hashPassword } from '@/lib/password';

vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({ user: { id: 'will-be-overridden', role: 'admin' } }),
}));
vi.mock('@/lib/data-source-manager', () => ({
  dataSourceManager: {
    testConnection: vi.fn().mockResolvedValue(undefined),
    destroyPool: vi.fn(),
  },
}));

import { auth } from '@/lib/auth';
import { GET, POST } from '@/app/api/admin/data-sources/route';
import {
  GET as GET_ONE,
  PUT,
  DELETE as DELETE_ONE,
} from '@/app/api/admin/data-sources/[id]/route';
import { POST as TEST_CONN } from '@/app/api/admin/data-sources/[id]/test/route';

async function seedAdmin() {
  const { pool } = await startTestDb();
  const hash = await hashPassword('pw12345678');
  const u = `admin_${Math.random().toString(36).slice(2, 8)}`;
  const { rows: [admin] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.users (username, email, password_hash, role)
     VALUES ($1, $2, $3, 'admin') RETURNING id`,
    [u, `${u}@x.com`, hash],
  );
  vi.mocked(auth).mockResolvedValue({ user: { id: admin.id, role: 'admin' } } as any);
  return admin.id;
}

const VALID_BODY = {
  name: 'Plant DB',
  host: 'db.example.com',
  port: 5432,
  database: 'process',
  schema: 'public',
  username: 'reader',
  password: 's3cr3t',
  sslMode: 'require',
};

function req(method: string, body?: unknown, url = 'http://localhost') {
  return new Request(url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
}

describe('GET /api/admin/data-sources', () => {
  beforeEach(() => startTestDb());

  it('returns 401 when unauthenticated', async () => {
    vi.mocked(auth).mockResolvedValueOnce(null as any);
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it('returns 403 for designer', async () => {
    vi.mocked(auth).mockResolvedValueOnce({ user: { id: 'x', role: 'designer' } } as any);
    const res = await GET();
    expect(res.status).toBe(403);
  });

  it('returns empty array when none exist', async () => {
    await seedAdmin();
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it('never returns password_enc in response', async () => {
    await seedAdmin();
    await POST(req('POST', VALID_BODY));
    const res = await GET();
    const body = await res.json();
    expect(body[0]).not.toHaveProperty('passwordEnc');
    expect(body[0]).not.toHaveProperty('password_enc');
  });
});

describe('POST /api/admin/data-sources', () => {
  beforeEach(() => startTestDb());

  it('creates a data source and returns it without password', async () => {
    await seedAdmin();
    const res = await POST(req('POST', VALID_BODY));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.name).toBe('Plant DB');
    expect(body.host).toBe('db.example.com');
    expect(body).not.toHaveProperty('passwordEnc');
  });

  it('returns 400 for missing required fields', async () => {
    await seedAdmin();
    const res = await POST(req('POST', { name: 'No host' }));
    expect(res.status).toBe(400);
  });
});

describe('PUT /api/admin/data-sources/:id', () => {
  beforeEach(() => startTestDb());

  it('updates name without changing password when password omitted', async () => {
    await seedAdmin();
    const created = await (await POST(req('POST', VALID_BODY))).json();
    const ctx = { params: Promise.resolve({ id: created.id }) };
    const res = await PUT(req('PUT', { name: 'Updated Name' }), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.name).toBe('Updated Name');
  });
});

describe('DELETE /api/admin/data-sources/:id', () => {
  beforeEach(() => startTestDb());

  it('deletes the data source', async () => {
    await seedAdmin();
    const created = await (await POST(req('POST', VALID_BODY))).json();
    const ctx = { params: Promise.resolve({ id: created.id }) };
    const res = await DELETE_ONE(req('DELETE'), ctx);
    expect(res.status).toBe(204);
  });

  it('returns 404 for unknown id', async () => {
    await seedAdmin();
    const ctx = { params: Promise.resolve({ id: '00000000-0000-0000-0000-000000000000' }) };
    const res = await DELETE_ONE(req('DELETE'), ctx);
    expect(res.status).toBe(404);
  });
});

describe('POST /api/admin/data-sources/:id/test', () => {
  beforeEach(() => startTestDb());

  it('returns ok:true when connection succeeds', async () => {
    await seedAdmin();
    const created = await (await POST(req('POST', VALID_BODY))).json();
    const ctx = { params: Promise.resolve({ id: created.id }) };
    const res = await TEST_CONN(req('POST'), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});
```

- [ ] **Step 2: Run to verify failure**

```bash
pnpm test tests/integration/data-sources-api.test.ts
```

Expected: FAIL — route files not found.

- [ ] **Step 3: Create src/app/api/admin/data-sources/route.ts**

```ts
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { dataSources } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';
import { encrypt } from '@/lib/crypto';
import { desc } from 'drizzle-orm';

const CreateBody = z.object({
  name: z.string().min(1).max(255),
  host: z.string().min(1).max(255),
  port: z.number().int().min(1).max(65535).default(5432),
  database: z.string().min(1).max(255),
  schema: z.string().min(1).max(255).default('public'),
  username: z.string().min(1).max(255),
  password: z.string().min(1),
  sslMode: z.enum(['disable', 'require', 'verify-full']).default('require'),
});

function omitPassword<T extends { passwordEnc?: unknown }>(row: T) {
  const { passwordEnc: _, ...rest } = row;
  return rest;
}

export async function GET(): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'admin')) return Response.json({ error: 'forbidden' }, { status: 403 });

  const rows = await getDb()
    .select()
    .from(dataSources)
    .orderBy(desc(dataSources.createdAt));

  return Response.json(rows.map(omitPassword));
}

export async function POST(req: Request): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'admin')) return Response.json({ error: 'forbidden' }, { status: 403 });

  let raw: unknown;
  try { raw = await req.json(); } catch { return Response.json({ error: 'invalid_json' }, { status: 400 }); }

  const parsed = CreateBody.safeParse(raw);
  if (!parsed.success) return Response.json({ error: 'invalid_input', issues: parsed.error.flatten() }, { status: 400 });

  const { password, ...rest } = parsed.data;
  const [created] = await getDb()
    .insert(dataSources)
    .values({ ...rest, passwordEnc: encrypt(password), createdBy: session.user.id })
    .returning();

  return Response.json(omitPassword(created), { status: 201 });
}
```

- [ ] **Step 4: Create src/app/api/admin/data-sources/[id]/route.ts**

```ts
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { dataSources, tagBindings } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';
import { encrypt } from '@/lib/crypto';
import { dataSourceManager } from '@/lib/data-source-manager';

const UpdateBody = z.object({
  name: z.string().min(1).max(255).optional(),
  host: z.string().min(1).max(255).optional(),
  port: z.number().int().min(1).max(65535).optional(),
  database: z.string().min(1).max(255).optional(),
  schema: z.string().min(1).max(255).optional(),
  username: z.string().min(1).max(255).optional(),
  password: z.string().min(1).optional(),
  sslMode: z.enum(['disable', 'require', 'verify-full']).optional(),
});

function omitPassword<T extends { passwordEnc?: unknown }>(row: T) {
  const { passwordEnc: _, ...rest } = row;
  return rest;
}

async function requireAdmin() {
  const session = await auth();
  if (!session?.user) return { error: Response.json({ error: 'unauthenticated' }, { status: 401 }) };
  if (!hasRole(session.user.role, 'admin')) return { error: Response.json({ error: 'forbidden' }, { status: 403 }) };
  return { session };
}

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await requireAdmin();
  if ('error' in auth) return auth.error;

  const { id } = await ctx.params;
  const [ds] = await getDb().select().from(dataSources).where(eq(dataSources.id, id)).limit(1);
  if (!ds) return Response.json({ error: 'not_found' }, { status: 404 });
  return Response.json(omitPassword(ds));
}

export async function PUT(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await requireAdmin();
  if ('error' in auth) return auth.error;

  const { id } = await ctx.params;
  let raw: unknown;
  try { raw = await req.json(); } catch { return Response.json({ error: 'invalid_json' }, { status: 400 }); }

  const parsed = UpdateBody.safeParse(raw);
  if (!parsed.success) return Response.json({ error: 'invalid_input', issues: parsed.error.flatten() }, { status: 400 });

  const { password, ...fields } = parsed.data;
  const update = { ...fields, ...(password ? { passwordEnc: encrypt(password) } : {}), updatedAt: new Date() };

  const [updated] = await getDb().update(dataSources).set(update).where(eq(dataSources.id, id)).returning();
  if (!updated) return Response.json({ error: 'not_found' }, { status: 404 });

  dataSourceManager.destroyPool(id);
  return Response.json(omitPassword(updated));
}

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await requireAdmin();
  if ('error' in auth) return auth.error;

  const { id } = await ctx.params;
  const db = getDb();

  const [binding] = await db.select({ id: tagBindings.id }).from(tagBindings).where(eq(tagBindings.dataSourceId, id)).limit(1);
  if (binding) return Response.json({ error: 'in_use', message: 'data source has active tag bindings' }, { status: 400 });

  const [deleted] = await db.delete(dataSources).where(eq(dataSources.id, id)).returning({ id: dataSources.id });
  if (!deleted) return Response.json({ error: 'not_found' }, { status: 404 });

  dataSourceManager.destroyPool(id);
  return new Response(null, { status: 204 });
}
```

- [ ] **Step 5: Create src/app/api/admin/data-sources/[id]/test/route.ts**

```ts
import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/rbac';
import { dataSourceManager } from '@/lib/data-source-manager';

export async function POST(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'admin')) return Response.json({ error: 'forbidden' }, { status: 403 });

  const { id } = await ctx.params;
  try {
    await dataSourceManager.testConnection(id);
    return Response.json({ ok: true });
  } catch (err) {
    return Response.json({ ok: false, error: err instanceof Error ? err.message : 'connection failed' });
  }
}
```

- [ ] **Step 6: Run tests to verify pass**

```bash
pnpm test tests/integration/data-sources-api.test.ts
```

Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add src/app/api/admin/data-sources/ tests/integration/data-sources-api.test.ts
git commit -m "feat: add data sources admin API (CRUD + test connection)"
```

---

## Task 5: Tags + Bindings API

**Files:**
- Create: `src/app/api/displays/[id]/tags/route.ts`
- Create: `src/app/api/tags/[id]/route.ts`
- Create: `src/app/api/tags/[id]/binding/route.ts`
- Create: `src/app/api/tags/[id]/test/route.ts`
- Modify: `src/app/api/displays/[id]/route.ts`
- Create: `tests/integration/tags-api.test.ts`

- [ ] **Step 1: Write failing integration tests**

Create `tests/integration/tags-api.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { startTestDb } from '../helpers/db';
import { hashPassword } from '@/lib/password';

vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({ user: { id: 'will-be-overridden', role: 'designer' } }),
}));
vi.mock('@/lib/data-source-manager', () => ({
  dataSourceManager: {
    getPool: vi.fn().mockResolvedValue({
      connect: vi.fn().mockResolvedValue({
        query: vi.fn()
          .mockResolvedValueOnce(undefined)  // BEGIN READ ONLY
          .mockResolvedValueOnce(undefined)  // SET LOCAL statement_timeout
          .mockResolvedValueOnce({ rows: [{ value: 72.4, ts: new Date('2026-01-01') }] }) // SELECT
          .mockResolvedValueOnce(undefined), // COMMIT
        release: vi.fn(),
      }),
    }),
  },
}));

import { auth } from '@/lib/auth';
import { GET as GET_DISPLAY } from '@/app/api/displays/[id]/route';
import { GET, POST } from '@/app/api/displays/[id]/tags/route';
import { PUT, DELETE } from '@/app/api/tags/[id]/route';
import { PUT as PUT_BINDING } from '@/app/api/tags/[id]/binding/route';
import { POST as TEST_BINDING } from '@/app/api/tags/[id]/test/route';

async function seedDesigner(role = 'designer') {
  const { pool } = await startTestDb();
  const hash = await hashPassword('pw');
  const u = `user_${Math.random().toString(36).slice(2, 8)}`;
  const { rows: [user] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.users (username, email, password_hash, role)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [u, `${u}@x.com`, hash, role],
  );
  vi.mocked(auth).mockResolvedValue({ user: { id: user.id, role } } as any);
  return user.id;
}

async function seedDisplay(userId: string) {
  const { pool } = await startTestDb();
  const { rows: [d] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.displays (name, slug, created_by, updated_by, diagram_width, diagram_height)
     VALUES ('Test', 'test-display-${Math.random().toString(36).slice(2,6)}', $1, $1, 1920, 1080) RETURNING id`,
    [userId],
  );
  return d.id;
}

async function seedDataSource() {
  const { pool } = await startTestDb();
  const { rows: [ds] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.data_sources (name, host, port, database, schema, username, password_enc, ssl_mode)
     VALUES ('DS', 'h', 5432, 'd', 'public', 'u', 'enc.enc.enc', 'require') RETURNING id`,
  );
  return ds.id;
}

const TAG_BODY = { label: 'Zone Temp', x: 25.0, y: 30.0, unit: '°C', decimalPlaces: 1 };

function req(method: string, body?: unknown) {
  return new Request('http://localhost', {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
}

describe('GET /api/displays/:id/tags', () => {
  beforeEach(() => startTestDb());

  it('returns empty array when no tags exist', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const ctx = { params: Promise.resolve({ id: did }) };
    const res = await GET(req('GET'), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });
});

describe('POST /api/displays/:id/tags', () => {
  beforeEach(() => startTestDb());

  it('creates a tag and returns it', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const ctx = { params: Promise.resolve({ id: did }) };
    const res = await POST(req('POST', TAG_BODY), ctx);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.label).toBe('Zone Temp');
    expect(body.x).toBeCloseTo(25.0);
    expect(body.binding).toBeNull();
  });

  it('returns 403 for viewer', async () => {
    const uid = await seedDesigner('viewer');
    const did = await seedDisplay(uid);
    vi.mocked(auth).mockResolvedValueOnce({ user: { id: uid, role: 'viewer' } } as any);
    const ctx = { params: Promise.resolve({ id: did }) };
    const res = await POST(req('POST', TAG_BODY), ctx);
    expect(res.status).toBe(403);
  });
});

describe('PUT /api/tags/:id', () => {
  beforeEach(() => startTestDb());

  it('updates label and position', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const created = await (await POST(req('POST', TAG_BODY), { params: Promise.resolve({ id: did }) })).json();
    const ctx = { params: Promise.resolve({ id: created.id }) };
    const res = await PUT(req('PUT', { label: 'Updated', x: 50.0, y: 60.0 }), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.label).toBe('Updated');
    expect(body.x).toBeCloseTo(50.0);
  });
});

describe('DELETE /api/tags/:id', () => {
  beforeEach(() => startTestDb());

  it('deletes a tag', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const created = await (await POST(req('POST', TAG_BODY), { params: Promise.resolve({ id: did }) })).json();
    const ctx = { params: Promise.resolve({ id: created.id }) };
    const res = await DELETE(req('DELETE'), ctx);
    expect(res.status).toBe(204);
  });
});

describe('PUT /api/tags/:id/binding', () => {
  beforeEach(() => startTestDb());

  it('creates a binding for a tag', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const dsId = await seedDataSource();
    const created = await (await POST(req('POST', TAG_BODY), { params: Promise.resolve({ id: did }) })).json();
    const ctx = { params: Promise.resolve({ id: created.id }) };
    const bindingBody = {
      dataSourceId: dsId,
      queryBuilder: {
        table: 'sensor_readings',
        valueColumn: 'value',
        timeColumn: 'recorded_at',
        filterColumn: 'sensor_id',
        filterValue: 'TEMP-001',
      },
      pollInterval: 5,
    };
    const res = await PUT_BINDING(req('PUT', bindingBody), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.dataSourceId).toBe(dsId);
    expect(body.pollInterval).toBe(5);
  });
});

describe('POST /api/tags/:id/test', () => {
  beforeEach(() => startTestDb());

  it('returns value from mocked data source', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    const dsId = await seedDataSource();
    const created = await (await POST(req('POST', TAG_BODY), { params: Promise.resolve({ id: did }) })).json();
    const tagCtx = { params: Promise.resolve({ id: created.id }) };
    await PUT_BINDING(req('PUT', {
      dataSourceId: dsId,
      queryBuilder: { table: 'sr', valueColumn: 'v', timeColumn: 'ts', filterColumn: 'sid', filterValue: 'T1' },
      pollInterval: 5,
    }), tagCtx);
    const res = await TEST_BINDING(req('POST'), tagCtx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.value).toBe(72.4);
  });
});

describe('GET /api/displays/:id includes tags', () => {
  beforeEach(() => startTestDb());

  it('includes tags array in display GET response', async () => {
    const uid = await seedDesigner();
    const did = await seedDisplay(uid);
    await POST(req('POST', TAG_BODY), { params: Promise.resolve({ id: did }) });
    const ctx = { params: Promise.resolve({ id: did }) };
    const res = await GET_DISPLAY(req('GET'), ctx);
    const body = await res.json();
    expect(body.tags).toHaveLength(1);
    expect(body.tags[0].label).toBe('Zone Temp');
  });
});
```

- [ ] **Step 2: Run to verify failure**

```bash
pnpm test tests/integration/tags-api.test.ts
```

Expected: FAIL — route files not found.

- [ ] **Step 3: Create src/app/api/displays/[id]/tags/route.ts**

```ts
import { z } from 'zod';
import { eq, inArray } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { tags, tagBindings } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';

const CreateBody = z.object({
  label: z.string().min(1).max(255),
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  unit: z.string().max(50).optional(),
  decimalPlaces: z.number().int().min(0).max(4).optional(),
  thresholds: z.array(z.object({
    min: z.number(),
    max: z.number().nullable(),
    color: z.string(),
  })).optional(),
});

async function getTagsWithBindings(displayId: string) {
  const db = getDb();
  const rows = await db.select().from(tags).where(eq(tags.displayId, displayId));
  const bindings = rows.length
    ? await db.select().from(tagBindings).where(
        eq(tagBindings.tagId, rows.map((r) => r.id)[0]),
      )
    : [];
  const bindingMap = new Map(bindings.map((b) => [b.tagId, b]));
  return rows.map((t) => ({ ...t, binding: bindingMap.get(t.id) ?? null }));
}

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  const { id } = await ctx.params;
  const rows = await getTagsWithBindings(id);
  return Response.json(rows);
}

export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'designer')) return Response.json({ error: 'forbidden' }, { status: 403 });

  const { id: displayId } = await ctx.params;
  let raw: unknown;
  try { raw = await req.json(); } catch { return Response.json({ error: 'invalid_json' }, { status: 400 }); }

  const parsed = CreateBody.safeParse(raw);
  if (!parsed.success) return Response.json({ error: 'invalid_input', issues: parsed.error.flatten() }, { status: 400 });

  const [created] = await getDb()
    .insert(tags)
    .values({ displayId, ...parsed.data, thresholds: parsed.data.thresholds ?? [] })
    .returning();

  return Response.json({ ...created, binding: null }, { status: 201 });
}
```

Note: The `getTagsWithBindings` function above has a bug — it only fetches the binding for the first tag's ID. Replace it with:

```ts
async function getTagsWithBindings(displayId: string) {
  const db = getDb();
  const rows = await db.select().from(tags).where(eq(tags.displayId, displayId));
  if (!rows.length) return [];
  const tagIds = rows.map((r) => r.id);
  const bindings = await db.select().from(tagBindings).where(inArray(tagBindings.tagId, tagIds));
  const bindingMap = new Map(bindings.map((b) => [b.tagId, b]));
  return rows.map((t) => ({ ...t, binding: bindingMap.get(t.id) ?? null }));
}
```

- [ ] **Step 4: Create src/app/api/tags/[id]/route.ts**

```ts
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { tags } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';

const UpdateBody = z.object({
  label: z.string().min(1).max(255).optional(),
  x: z.number().min(0).max(100).optional(),
  y: z.number().min(0).max(100).optional(),
  unit: z.string().max(50).nullable().optional(),
  decimalPlaces: z.number().int().min(0).max(4).optional(),
  thresholds: z.array(z.object({
    min: z.number(),
    max: z.number().nullable(),
    color: z.string(),
  })).optional(),
});

export async function PUT(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'designer')) return Response.json({ error: 'forbidden' }, { status: 403 });

  const { id } = await ctx.params;
  let raw: unknown;
  try { raw = await req.json(); } catch { return Response.json({ error: 'invalid_json' }, { status: 400 }); }

  const parsed = UpdateBody.safeParse(raw);
  if (!parsed.success) return Response.json({ error: 'invalid_input', issues: parsed.error.flatten() }, { status: 400 });

  const [updated] = await getDb()
    .update(tags)
    .set({ ...parsed.data, updatedAt: new Date() })
    .where(eq(tags.id, id))
    .returning();

  if (!updated) return Response.json({ error: 'not_found' }, { status: 404 });
  return Response.json(updated);
}

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'designer')) return Response.json({ error: 'forbidden' }, { status: 403 });

  const { id } = await ctx.params;
  const [deleted] = await getDb().delete(tags).where(eq(tags.id, id)).returning({ id: tags.id });
  if (!deleted) return Response.json({ error: 'not_found' }, { status: 404 });
  return new Response(null, { status: 204 });
}
```

- [ ] **Step 5: Create src/app/api/tags/[id]/binding/route.ts**

```ts
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { tagBindings } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';

const QueryBuilderSchema = z.object({
  table: z.string().min(1),
  valueColumn: z.string().min(1),
  timeColumn: z.string().min(1),
  filterColumn: z.string().min(1),
  filterValue: z.string().min(1),
});

const BindingBody = z.object({
  dataSourceId: z.string().uuid(),
  queryBuilder: QueryBuilderSchema,
  pollInterval: z.number().int().min(1).default(5),
  transform: z.object({ expression: z.string().min(1) }).nullable().optional(),
});

export async function PUT(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'designer')) return Response.json({ error: 'forbidden' }, { status: 403 });

  const { id: tagId } = await ctx.params;
  let raw: unknown;
  try { raw = await req.json(); } catch { return Response.json({ error: 'invalid_json' }, { status: 400 }); }

  const parsed = BindingBody.safeParse(raw);
  if (!parsed.success) return Response.json({ error: 'invalid_input', issues: parsed.error.flatten() }, { status: 400 });

  const db = getDb();
  const [existing] = await db.select({ id: tagBindings.id }).from(tagBindings).where(eq(tagBindings.tagId, tagId)).limit(1);

  let result;
  if (existing) {
    [result] = await db.update(tagBindings).set({ ...parsed.data, transform: parsed.data.transform ?? null }).where(eq(tagBindings.tagId, tagId)).returning();
  } else {
    [result] = await db.insert(tagBindings).values({ tagId, ...parsed.data, transform: parsed.data.transform ?? null }).returning();
  }

  return Response.json(result);
}
```

- [ ] **Step 6: Create src/app/api/tags/[id]/test/route.ts**

```ts
import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { tagBindings } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';
import { dataSourceManager } from '@/lib/data-source-manager';

export async function POST(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'designer')) return Response.json({ error: 'forbidden' }, { status: 403 });

  const { id: tagId } = await ctx.params;
  const [binding] = await getDb()
    .select()
    .from(tagBindings)
    .where(eq(tagBindings.tagId, tagId))
    .limit(1);

  if (!binding) return Response.json({ error: 'no_binding' }, { status: 404 });

  const qb = binding.queryBuilder as {
    table: string; valueColumn: string; timeColumn: string;
    filterColumn: string; filterValue: string;
  };

  try {
    const pool = await dataSourceManager.getPool(binding.dataSourceId);
    const client = await pool.connect();
    try {
      await client.query('BEGIN READ ONLY');
      await client.query("SET LOCAL statement_timeout = '3000ms'");
      const result = await client.query(
        `SELECT ${qb.valueColumn} AS value, ${qb.timeColumn} AS ts
         FROM ${qb.table}
         WHERE ${qb.filterColumn} = $1
         ORDER BY ${qb.timeColumn} DESC LIMIT 1`,
        [qb.filterValue],
      );
      await client.query('COMMIT');
      if (!result.rows.length) return Response.json({ error: 'no_data' }, { status: 404 });
      return Response.json({ value: result.rows[0].value, timestamp: result.rows[0].ts });
    } finally {
      client.release();
    }
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : 'query failed' });
  }
}
```

- [ ] **Step 7: Update GET in src/app/api/displays/[id]/route.ts to include tags**

Add `tags` and `tagBindings` to the imports at the top:

```ts
import { displays, displayLayers, tags, tagBindings } from '@/lib/db/schema';
import { eq, inArray } from 'drizzle-orm';
```

Then in the `GET` handler, after the existing `layers` query, add:

```ts
  const tagRows = await db.select().from(tags).where(eq(tags.displayId, display.id));
  const bindingRows = tagRows.length
    ? await db.select().from(tagBindings).where(inArray(tagBindings.tagId, tagRows.map((t) => t.id)))
    : [];
  const bindingMap = new Map(bindingRows.map((b) => [b.tagId, b]));
  const tagsWithBindings = tagRows.map((t) => ({ ...t, binding: bindingMap.get(t.id) ?? null }));

  return Response.json({ ...display, layers, tags: tagsWithBindings });
```

- [ ] **Step 8: Run tags tests to verify pass**

```bash
pnpm test tests/integration/tags-api.test.ts
```

Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add src/app/api/displays/[id]/tags/ src/app/api/tags/ src/app/api/displays/[id]/route.ts tests/integration/tags-api.test.ts
git commit -m "feat: add tags + bindings API; include tags in display GET"
```

---

## Task 6: TagNode + Toolbar + Canvas Integration

**Files:**
- Modify: `src/lib/canvas/db-to-flow.ts`
- Create: `src/app/displays/[slug]/canvas/nodes/TagNode.tsx`
- Modify: `src/app/displays/[slug]/canvas/EditorToolbar.tsx`
- Modify: `src/app/displays/[slug]/canvas/useCanvasSave.ts`
- Modify: `src/app/displays/[slug]/canvas/DiagramCanvas.tsx`

- [ ] **Step 1: Add TagNodeData + dbTagToNode to db-to-flow.ts**

Add to `src/lib/canvas/db-to-flow.ts`:

```ts
import { percentToPixels } from './percent-convert';

export interface TagNodeData {
  tagId: string;
  label: string;
  unit: string | null;
  decimalPlaces: number;
  thresholds: Array<{ min: number; max: number | null; color: string }>;
  binding: {
    id: string;
    dataSourceId: string;
    queryBuilder: {
      table: string;
      valueColumn: string;
      timeColumn: string;
      filterColumn: string;
      filterValue: string;
    };
    pollInterval: number;
    transform: { expression: string } | null;
  } | null;
  liveValue?: unknown;
  quality?: 'good' | 'error';
  [key: string]: unknown;
}

export interface TagRow {
  id: string;
  label: string;
  x: number;
  y: number;
  unit: string | null;
  decimalPlaces: number;
  thresholds: unknown;
  binding: TagNodeData['binding'];
}

export function dbTagToNode(
  tag: TagRow,
  canvasWidth: number,
  canvasHeight: number,
): Node {
  const position = percentToPixels(tag.x, tag.y, canvasWidth, canvasHeight);
  return {
    id: tag.id,
    type: 'tag',
    position,
    data: {
      tagId: tag.id,
      label: tag.label,
      unit: tag.unit,
      decimalPlaces: tag.decimalPlaces,
      thresholds: (tag.thresholds as TagNodeData['thresholds']) ?? [],
      binding: tag.binding,
    } satisfies TagNodeData,
    draggable: true,
    selectable: true,
  };
}
```

Also add a unit test for `dbTagToNode` in `tests/unit/canvas/db-to-flow.test.ts`:

```ts
describe('dbTagToNode', () => {
  it('converts tag percentage position to canvas pixels', () => {
    const tag: TagRow = {
      id: 'tag-1', label: 'Temp', x: 50, y: 25,
      unit: '°C', decimalPlaces: 1, thresholds: [], binding: null,
    };
    const node = dbTagToNode(tag, 1920, 1080);
    expect(node.type).toBe('tag');
    expect(node.position).toEqual({ x: 960, y: 270 });
    expect((node.data as TagNodeData).label).toBe('Temp');
  });
});
```

Run: `pnpm test tests/unit/canvas/`  — expected PASS.

- [ ] **Step 2: Create TagNode component**

Create `src/app/displays/[slug]/canvas/nodes/TagNode.tsx`:

```tsx
'use client';
import { memo } from 'react';
import type { TagNodeData } from '@/lib/canvas/db-to-flow';

export function resolveThresholdColor(
  value: number,
  thresholds: TagNodeData['thresholds'],
): string | null {
  for (const t of thresholds) {
    if (value >= t.min && (t.max === null || value < t.max)) return t.color;
  }
  return null;
}

function TagNodeInner({ data }: { data: TagNodeData }) {
  let displayValue = '–';
  let borderColor = '#6b7280';

  if (data.liveValue !== undefined) {
    const num = Number(data.liveValue);
    if (Number.isNaN(num)) {
      displayValue = 'ERR';
      borderColor = '#ef4444';
    } else {
      const decimals = data.decimalPlaces ?? 1;
      displayValue = `${num.toFixed(decimals)}${data.unit ? ` ${data.unit}` : ''}`;
      const color = resolveThresholdColor(num, data.thresholds ?? []);
      if (color) borderColor = color;
    }
  }

  return (
    <div
      className="min-w-[100px] rounded border-2 bg-white px-2 py-1 text-xs shadow-sm select-none"
      style={{ borderColor }}
    >
      <div className="truncate text-gray-500">{data.label}</div>
      <div className="font-mono text-sm text-gray-900">{displayValue}</div>
    </div>
  );
}

export const TagNode = memo(TagNodeInner);
```

- [ ] **Step 3: Add 'tag' to ActiveTool in EditorToolbar.tsx**

In `src/app/displays/[slug]/canvas/EditorToolbar.tsx`:

Change the type export:
```ts
export type ActiveTool = 'select' | 'connector' | 'delete' | 'image' | 'tag' | ShapeType;
```

Add to the keyboard handler inside the `useEffect` (after the `'i'` line):
```ts
if (e.key === 't' || e.key === 'T') onToolChange('tag');
```

Add the Tag tool button after the Image button (before the `<input ref={fileInputRef}...>`):
```tsx
{/* Tag */}
<ToolButton label="Tag" shortcut="T" active={activeTool === 'tag'}
  onClick={() => { onToolChange('tag'); setPaletteOpen(false); }}>
  ⬡
</ToolButton>
```

- [ ] **Step 4: Update useCanvasSave to skip tag nodes**

In `src/app/displays/[slug]/canvas/useCanvasSave.ts`, change the filter in `save`:

```ts
const elementNodes = nodes.filter(
  (n) => n.id !== BACKGROUND_NODE_ID && n.type !== 'tag',
);
```

- [ ] **Step 5: Update DiagramCanvas to load + place + drag-save tags + Socket.io**

In `src/app/displays/[slug]/canvas/DiagramCanvas.tsx`, make the following changes:

**Add imports:**
```ts
import { io } from 'socket.io-client';
import { TagNode, type TagNodeData } from './nodes/TagNode';
import { dbTagToNode, type TagRow } from '@/lib/canvas/db-to-flow';
import { pixelsToPercent } from '@/lib/canvas/percent-convert';
import type { NodeDragHandler } from '@xyflow/react';
```

**Update nodeTypes:**
```ts
const nodeTypes = { background: BackgroundNode, shape: ShapeNode, image: ImageNode, tag: TagNode };
```

**In the loading `useEffect` (after fetching elements), add a second fetch for tags:**
```ts
fetch(`/api/displays/${displayId}/elements`)
  .then(...)
  .then(({ elements, connectors }) => {
    const elementNodes = elements.map((el) =>
      dbElementToNode(el, localCanvasWidth, localCanvasHeight, displayId),
    );

    // Fetch tags separately and add as TagNodes
    return fetch(`/api/displays/${displayId}/tags`)
      .then((r) => r.ok ? r.json() : [])
      .then((tagRows: TagRow[]) => {
        const tagNodes = tagRows.map((t) =>
          dbTagToNode(t, localCanvasWidth, localCanvasHeight),
        );
        setNodes([bgNode, ...elementNodes, ...tagNodes]);
        setEdges(connectors.map((c) => dbConnectorToEdge(c)));
        hasLoadedRef.current = true;
      });
  })
```

**Add tag placement handler (new async function inside DiagramCanvasInner):**
```ts
const { screenToFlowPosition } = useReactFlow();

async function placeTag(xPct: number, yPct: number) {
  try {
    const res = await fetch(`/api/displays/${displayId}/tags`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ label: 'New Tag', x: xPct, y: yPct }),
    });
    if (!res.ok) return;
    const tag: TagRow & { binding: null } = await res.json();
    setNodes((nds) => [...nds, dbTagToNode(tag, localCanvasWidth, localCanvasHeight)]);
  } catch { /* silent */ }
}
```

**Replace the existing `onPaneClick` prop on `<ReactFlow>` with a handler that also handles tag placement:**
```ts
const handlePaneClick = useCallback(
  (e: React.MouseEvent) => {
    setSelectedNode(null);
    setSelectedEdge(null);
    if (activeTool === 'tag' && editMode) {
      const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      const { x, y } = pixelsToPercent(pos.x, pos.y, localCanvasWidth, localCanvasHeight);
      placeTag(x, y);
      setActiveTool('select');
    }
  },
  [activeTool, editMode, screenToFlowPosition, localCanvasWidth, localCanvasHeight],
);
```

Pass `onPaneClick={handlePaneClick}` to `<ReactFlow>`.

**Add drag-stop handler for tag position persistence:**
```ts
const onNodeDragStop: NodeDragHandler = useCallback(
  async (_, node) => {
    if (node.type !== 'tag') return;
    const { x, y } = pixelsToPercent(
      node.position.x,
      node.position.y,
      localCanvasWidth,
      localCanvasHeight,
    );
    try {
      await fetch(`/api/tags/${node.id}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ x, y }),
      });
    } catch { /* silent — position restores on reload */ }
  },
  [localCanvasWidth, localCanvasHeight],
);
```

Pass `onNodeDragStop={onNodeDragStop}` to `<ReactFlow>`.

**Add Socket.io subscription for live values (view mode only):**
```ts
useEffect(() => {
  if (editMode) return;
  const socket = io({ path: '/api/realtime' });
  socket.emit('subscribe', { displayId });

  socket.on('batch_update', ({ updates }: { updates: Array<{ tagId: string; value: unknown; quality: string }> }) => {
    setNodes((nds) =>
      nds.map((n) => {
        if (n.type !== 'tag') return n;
        const u = updates.find((u) => u.tagId === n.id);
        if (!u) return n;
        return { ...n, data: { ...n.data, liveValue: u.value, quality: u.quality } };
      }),
    );
  });

  socket.on('tag_update', ({ tagId, value, quality }: { tagId: string; value: unknown; quality: string }) => {
    setNodes((nds) =>
      nds.map((n) =>
        n.id === tagId && n.type === 'tag'
          ? { ...n, data: { ...n.data, liveValue: value, quality } }
          : n,
      ),
    );
  });

  return () => {
    socket.emit('unsubscribe', { displayId });
    socket.disconnect();
  };
}, [displayId, editMode]);
```

- [ ] **Step 6: Manual verification**

```bash
pnpm dev
```

1. Log in as a designer, open a display, enter edit mode.
2. Click the ⬡ Tag tool (or press `T`). Click on the canvas — a "New Tag" chip appears.
3. Drag the tag to reposition it. Reload the page — tag is at the new position.
4. Run the canvas unit tests: `pnpm test tests/unit/canvas/`

- [ ] **Step 7: Commit**

```bash
git add src/lib/canvas/db-to-flow.ts src/app/displays/[slug]/canvas/nodes/TagNode.tsx src/app/displays/[slug]/canvas/EditorToolbar.tsx src/app/displays/[slug]/canvas/useCanvasSave.ts src/app/displays/[slug]/canvas/DiagramCanvas.tsx tests/unit/canvas/
git commit -m "feat: add TagNode, tag toolbar tool, canvas tag loading and drag-save"
```

---

## Task 7: PropertyPanel Tag Config Section

**Files:**
- Modify: `src/app/displays/[slug]/canvas/PropertyPanel.tsx`

- [ ] **Step 1: Add tag config rendering to PropertyPanel**

The `PropertyPanel` currently only handles shape/image nodes. Add a tag branch. Open `src/app/displays/[slug]/canvas/PropertyPanel.tsx` and add the following after the existing import block:

```ts
import type { TagNodeData } from '@/lib/canvas/db-to-flow';
import { useState, useEffect } from 'react';
```

Then add this helper and component before `export function PropertyPanel`:

```tsx
function ThresholdRow({
  threshold,
  onChange,
  onRemove,
}: {
  threshold: { min: number; max: number | null; color: string };
  onChange: (t: typeof threshold) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex gap-1 items-center text-xs">
      <input type="number" placeholder="min" className="w-16 rounded border px-1 py-0.5"
        value={threshold.min}
        onChange={(e) => onChange({ ...threshold, min: Number(e.target.value) })} />
      <span>–</span>
      <input type="number" placeholder="max" className="w-16 rounded border px-1 py-0.5"
        value={threshold.max ?? ''}
        onChange={(e) => onChange({ ...threshold, max: e.target.value === '' ? null : Number(e.target.value) })} />
      <input type="color" className="h-6 w-8 cursor-pointer rounded border p-0"
        value={threshold.color}
        onChange={(e) => onChange({ ...threshold, color: e.target.value })} />
      <button onClick={onRemove} className="text-red-500 hover:text-red-700">✕</button>
    </div>
  );
}

function TagConfigPanel({ node }: { node: { id: string; data: TagNodeData } }) {
  const data = node.data;
  const [label, setLabel] = useState(data.label);
  const [unit, setUnit] = useState(data.unit ?? '');
  const [decimals, setDecimals] = useState(data.decimalPlaces);
  const [thresholds, setThresholds] = useState(data.thresholds ?? []);
  const [dataSources, setDataSources] = useState<Array<{ id: string; name: string }>>([]);
  const [binding, setBinding] = useState(data.binding);
  const [qb, setQb] = useState(data.binding?.queryBuilder ?? {
    table: '', valueColumn: '', timeColumn: '', filterColumn: '', filterValue: '',
  });
  const [pollInterval, setPollInterval] = useState(data.binding?.pollInterval ?? 5);
  const [transform, setTransform] = useState(data.binding?.transform?.expression ?? '');
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testLoading, setTestLoading] = useState(false);

  useEffect(() => {
    fetch('/api/admin/data-sources')
      .then((r) => r.ok ? r.json() : [])
      .then(setDataSources)
      .catch(() => {});
  }, []);

  async function saveField(fields: Record<string, unknown>) {
    await fetch(`/api/tags/${node.id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(fields),
    });
  }

  async function applyBinding() {
    const body = {
      dataSourceId: binding?.dataSourceId,
      queryBuilder: qb,
      pollInterval,
      transform: transform ? { expression: transform } : null,
    };
    await fetch(`/api/tags/${node.id}/binding`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  async function runTest() {
    setTestLoading(true);
    setTestResult(null);
    try {
      const res = await fetch(`/api/tags/${node.id}/test`, { method: 'POST' });
      const json = await res.json();
      setTestResult(json.error ? `Error: ${json.error}` : `Value: ${json.value}`);
    } catch {
      setTestResult('Network error');
    } finally {
      setTestLoading(false);
    }
  }

  async function deleteTag() {
    await fetch(`/api/tags/${node.id}`, { method: 'DELETE' });
    window.location.reload();
  }

  const noDataSources = dataSources.length === 0;

  return (
    <div className="absolute right-3 top-14 z-50 w-72 rounded-lg border bg-white p-3 shadow-lg text-xs space-y-3 overflow-y-auto max-h-[80vh]">
      <div className="font-semibold text-gray-700">Tag Config</div>

      <label className="block">
        <span className="text-gray-500">Label</span>
        <input className="mt-0.5 w-full rounded border px-2 py-1"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          onBlur={() => saveField({ label })} />
      </label>

      <label className="block">
        <span className="text-gray-500">Unit</span>
        <input className="mt-0.5 w-full rounded border px-2 py-1"
          value={unit}
          onChange={(e) => setUnit(e.target.value)}
          onBlur={() => saveField({ unit: unit || null })} />
      </label>

      <label className="block">
        <span className="text-gray-500">Decimal places</span>
        <input type="number" min={0} max={4} className="mt-0.5 w-20 rounded border px-2 py-1"
          value={decimals}
          onChange={(e) => setDecimals(Number(e.target.value))}
          onBlur={() => saveField({ decimalPlaces: decimals })} />
      </label>

      <div>
        <div className="text-gray-500 mb-1">Thresholds</div>
        <div className="space-y-1">
          {thresholds.map((t, i) => (
            <ThresholdRow key={i} threshold={t}
              onChange={(v) => {
                const next = thresholds.map((x, j) => j === i ? v : x);
                setThresholds(next);
                saveField({ thresholds: next });
              }}
              onRemove={() => {
                const next = thresholds.filter((_, j) => j !== i);
                setThresholds(next);
                saveField({ thresholds: next });
              }} />
          ))}
        </div>
        <button onClick={() => setThresholds([...thresholds, { min: 0, max: null, color: '#22c55e' }])}
          className="mt-1 text-blue-600 hover:underline">+ Add threshold</button>
      </div>

      <div className="border-t pt-2">
        <div className="font-semibold text-gray-700 mb-1">Data Binding</div>
        {noDataSources ? (
          <p className="text-gray-400 italic">No data sources configured — ask an admin to add one.</p>
        ) : (
          <div className="space-y-1">
            <label className="block">
              <span className="text-gray-500">Data source</span>
              <select className="mt-0.5 w-full rounded border px-2 py-1"
                value={binding?.dataSourceId ?? ''}
                onChange={(e) => setBinding((b) => ({ ...(b ?? { queryBuilder: qb, pollInterval, transform: null }), dataSourceId: e.target.value, id: b?.id ?? '' }))}>
                <option value="">— select —</option>
                {dataSources.map((ds) => <option key={ds.id} value={ds.id}>{ds.name}</option>)}
              </select>
            </label>
            {(['table', 'valueColumn', 'timeColumn', 'filterColumn', 'filterValue'] as const).map((field) => (
              <label key={field} className="block">
                <span className="text-gray-500">{field}</span>
                <input className="mt-0.5 w-full rounded border px-2 py-1"
                  value={(qb as Record<string, string>)[field] ?? ''}
                  onChange={(e) => setQb((q) => ({ ...q, [field]: e.target.value }))} />
              </label>
            ))}
            <label className="block">
              <span className="text-gray-500">Poll interval (s)</span>
              <input type="number" min={1} className="mt-0.5 w-20 rounded border px-2 py-1"
                value={pollInterval}
                onChange={(e) => setPollInterval(Number(e.target.value))} />
            </label>
            <label className="block">
              <span className="text-gray-500">Transform (optional)</span>
              <input className="mt-0.5 w-full rounded border px-2 py-1" placeholder="value * 0.01"
                value={transform}
                onChange={(e) => setTransform(e.target.value)} />
            </label>
            <div className="flex gap-1 pt-1">
              <button onClick={applyBinding}
                className="rounded bg-blue-600 px-2 py-1 text-white hover:bg-blue-700">Apply binding</button>
              <button onClick={runTest} disabled={testLoading}
                className="rounded bg-gray-100 px-2 py-1 text-gray-700 hover:bg-gray-200 disabled:opacity-50">
                {testLoading ? '…' : 'Test'}
              </button>
            </div>
            {testResult && <p className="text-gray-700 break-all">{testResult}</p>}
          </div>
        )}
      </div>

      <button onClick={deleteTag}
        className="w-full rounded border border-red-300 py-1 text-red-600 hover:bg-red-50">
        Delete tag
      </button>
    </div>
  );
}
```

Now in `PropertyPanel`'s exported function, add a branch before the existing shape/edge rendering:

```tsx
export function PropertyPanel({ selectedNode, selectedEdge }: PropertyPanelProps) {
  if (selectedNode?.type === 'tag') {
    return <TagConfigPanel node={selectedNode as { id: string; data: TagNodeData }} />;
  }
  // ... existing code unchanged
```

- [ ] **Step 2: Manual verification**

Start dev server. Enter edit mode, place a tag, click to select it. Verify the tag config panel appears with label, unit, threshold, and binding controls. Change the label and blur — verify it persists on reload.

- [ ] **Step 3: Commit**

```bash
git add src/app/displays/[slug]/canvas/PropertyPanel.tsx
git commit -m "feat: add tag config section to PropertyPanel"
```

---

## Task 8: Data Sources Admin Page

**Files:**
- Create: `src/app/admin/data-sources/page.tsx`
- Create: `src/app/admin/data-sources/_components/DataSourceDialog.tsx`

- [ ] **Step 1: Create DataSourceDialog component**

Create `src/app/admin/data-sources/_components/DataSourceDialog.tsx`:

```tsx
'use client';
import { useState } from 'react';

interface DataSource {
  id: string;
  name: string;
  host: string;
  port: number;
  database: string;
  schema: string;
  username: string;
  sslMode: string;
}

interface Props {
  existing?: DataSource;
  onClose: () => void;
  onSaved: () => void;
}

export function DataSourceDialog({ existing, onClose, onSaved }: Props) {
  const [form, setForm] = useState({
    name: existing?.name ?? '',
    host: existing?.host ?? '',
    port: existing?.port ?? 5432,
    database: existing?.database ?? '',
    schema: existing?.schema ?? 'public',
    username: existing?.username ?? '',
    password: '',
    sslMode: existing?.sslMode ?? 'require',
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  const set = (k: string, v: unknown) => setForm((f) => ({ ...f, [k]: v }));

  async function save() {
    setSaving(true);
    setError(null);
    const body = { ...form };
    if (!form.password && existing) delete (body as Record<string, unknown>).password;
    const res = await fetch(
      existing ? `/api/admin/data-sources/${existing.id}` : '/api/admin/data-sources',
      { method: existing ? 'PUT' : 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    );
    setSaving(false);
    if (!res.ok) { setError('Save failed'); return; }
    onSaved();
    onClose();
  }

  async function testConn() {
    if (!existing) return;
    setTestResult('Testing…');
    const res = await fetch(`/api/admin/data-sources/${existing.id}/test`, { method: 'POST' });
    const json = await res.json();
    setTestResult(json.ok ? '✓ Connected' : `✗ ${json.error}`);
  }

  const fields: Array<{ key: string; label: string; type?: string; min?: number; options?: string[] }> = [
    { key: 'name', label: 'Name' },
    { key: 'host', label: 'Host' },
    { key: 'port', label: 'Port', type: 'number', min: 1 },
    { key: 'database', label: 'Database' },
    { key: 'schema', label: 'Schema' },
    { key: 'username', label: 'Username' },
    { key: 'password', label: existing ? 'Password (leave blank to keep)' : 'Password', type: 'password' },
    { key: 'sslMode', label: 'SSL mode', options: ['disable', 'require', 'verify-full'] },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="w-96 rounded-lg bg-white p-6 shadow-xl">
        <h2 className="mb-4 text-base font-semibold">{existing ? 'Edit' : 'New'} Data Source</h2>
        <div className="space-y-2 text-sm">
          {fields.map(({ key, label, type, min, options }) => (
            <label key={key} className="block">
              <span className="text-gray-600">{label}</span>
              {options ? (
                <select className="mt-0.5 w-full rounded border px-2 py-1"
                  value={(form as Record<string, unknown>)[key] as string}
                  onChange={(e) => set(key, e.target.value)}>
                  {options.map((o) => <option key={o}>{o}</option>)}
                </select>
              ) : (
                <input type={type ?? 'text'} min={min} className="mt-0.5 w-full rounded border px-2 py-1"
                  value={(form as Record<string, unknown>)[key] as string | number}
                  onChange={(e) => set(key, type === 'number' ? Number(e.target.value) : e.target.value)} />
              )}
            </label>
          ))}
        </div>
        {error && <p className="mt-2 text-xs text-red-500">{error}</p>}
        {testResult && <p className="mt-2 text-xs">{testResult}</p>}
        <div className="mt-4 flex justify-between">
          <div className="flex gap-2">
            <button onClick={save} disabled={saving}
              className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700 disabled:opacity-50">
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button onClick={onClose} className="rounded border px-3 py-1.5 text-sm text-gray-700">Cancel</button>
          </div>
          {existing && (
            <button onClick={testConn} className="rounded border px-3 py-1.5 text-sm text-gray-600">Test connection</button>
          )}
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: Create the admin data sources page**

Create `src/app/admin/data-sources/page.tsx`:

```tsx
import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import AppShell from '@/components/AppShell';
import DataSourcesClient from './_components/DataSourcesClient';

export default async function DataSourcesPage() {
  const session = await auth();
  if (!session?.user) return null;
  if (session.user.role !== 'admin') redirect('/displays');

  return (
    <AppShell user={{ name: session.user.name ?? '', role: session.user.role }}>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Data Sources</h1>
      </div>
      <DataSourcesClient />
    </AppShell>
  );
}
```

Create `src/app/admin/data-sources/_components/DataSourcesClient.tsx`:

```tsx
'use client';
import { useEffect, useState, useCallback } from 'react';
import { DataSourceDialog } from './DataSourceDialog';

interface DataSource {
  id: string; name: string; host: string; port: number;
  database: string; schema: string; username: string; sslMode: string;
  createdAt: string;
}

export default function DataSourcesClient() {
  const [rows, setRows] = useState<DataSource[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<DataSource | undefined>();

  const load = useCallback(() => {
    fetch('/api/admin/data-sources').then((r) => r.json()).then(setRows).catch(() => {});
  }, []);

  useEffect(() => { load(); }, [load]);

  async function remove(id: string) {
    if (!confirm('Delete this data source?')) return;
    const res = await fetch(`/api/admin/data-sources/${id}`, { method: 'DELETE' });
    if (res.ok) load();
    else alert((await res.json()).message ?? 'Delete failed');
  }

  return (
    <div>
      <button onClick={() => { setEditing(undefined); setDialogOpen(true); }}
        className="mb-3 rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700">
        + New data source
      </button>

      <table className="w-full border-collapse text-sm">
        <thead className="bg-gray-100 text-left">
          <tr>
            <th className="px-2 py-1">Name</th>
            <th className="px-2 py-1">Host</th>
            <th className="px-2 py-1">Database</th>
            <th className="px-2 py-1">SSL</th>
            <th className="px-2 py-1"></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((ds) => (
            <tr key={ds.id} className="border-t">
              <td className="px-2 py-1 font-medium">{ds.name}</td>
              <td className="px-2 py-1 text-gray-500">{ds.host}:{ds.port}</td>
              <td className="px-2 py-1 text-gray-500">{ds.database}</td>
              <td className="px-2 py-1 text-gray-500">{ds.sslMode}</td>
              <td className="px-2 py-1 text-right space-x-2">
                <button onClick={() => { setEditing(ds); setDialogOpen(true); }}
                  className="text-blue-600 hover:underline">Edit</button>
                <button onClick={() => remove(ds.id)}
                  className="text-red-500 hover:underline">Delete</button>
              </td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr><td colSpan={5} className="px-2 py-4 text-center text-gray-400">No data sources yet.</td></tr>
          )}
        </tbody>
      </table>

      {dialogOpen && (
        <DataSourceDialog
          existing={editing}
          onClose={() => setDialogOpen(false)}
          onSaved={load}
        />
      )}
    </div>
  );
}
```

- [ ] **Step 3: Manual verification**

Navigate to `/admin/data-sources`. Create a data source — verify it appears in the list. Edit it — verify changes save. Click "Test connection" — verify it shows the test result. Delete — verify it disappears.

- [ ] **Step 4: Commit**

```bash
git add src/app/admin/data-sources/
git commit -m "feat: add data sources admin page with CRUD and connection test"
```

---

## Task 9: BatchDbPoller

**Files:**
- Create: `src/lib/batch-db-poller.ts`
- Create: `tests/unit/batch-db-poller.test.ts`

- [ ] **Step 1: Write failing tests**

Create `tests/unit/batch-db-poller.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/data-source-manager', () => ({
  dataSourceManager: { getPool: vi.fn() },
}));

import { dataSourceManager } from '@/lib/data-source-manager';
import { BatchDbPoller } from '@/lib/batch-db-poller';

const BINDING = {
  tagId: 'tag-1',
  dataSourceId: 'ds-1',
  queryBuilder: {
    table: 'sensor_readings',
    valueColumn: 'value',
    timeColumn: 'recorded_at',
    filterColumn: 'sensor_id',
    filterValue: 'TEMP-001',
  },
  pollInterval: 5,
  transform: null,
};

beforeEach(() => vi.clearAllMocks());

describe('BatchDbPoller', () => {
  it('groups bindings by (dataSourceId, table, pollInterval)', async () => {
    const emit = vi.fn();
    const mockClient = {
      query: vi.fn()
        .mockResolvedValueOnce(undefined) // BEGIN READ ONLY
        .mockResolvedValueOnce(undefined) // SET LOCAL statement_timeout
        .mockResolvedValue({ rows: [{ filter_val: 'TEMP-001', value: 42.5 }] }),
      release: vi.fn(),
    };
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(mockClient),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay('disp-1', [BINDING]);

    expect(dataSourceManager.getPool).toHaveBeenCalledWith('ds-1');
    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ tagId: 'tag-1', value: 42.5, quality: 'good' }),
    );
  });

  it('emits error quality on poll failure', async () => {
    const emit = vi.fn();
    vi.mocked(dataSourceManager.getPool).mockRejectedValue(new Error('pool error'));

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay('disp-1', [BINDING]);

    expect(emit).toHaveBeenCalledWith(
      expect.objectContaining({ tagId: 'tag-1', quality: 'error' }),
    );
  });

  it('getBatchUpdate returns cached values', async () => {
    const emit = vi.fn();
    const mockClient = {
      query: vi.fn()
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce(undefined)
        .mockResolvedValue({ rows: [{ filter_val: 'TEMP-001', value: 99 }] }),
      release: vi.fn(),
    };
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(mockClient),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay('disp-1', [BINDING]);
    const batch = poller.getBatchUpdate(['tag-1']);

    expect(batch).toHaveLength(1);
    expect(batch[0].value).toBe(99);
  });

  it('stopForDisplay removes tags and cleans empty groups', async () => {
    const emit = vi.fn();
    const mockClient = {
      query: vi.fn().mockResolvedValue({ rows: [] }),
      release: vi.fn(),
    };
    vi.mocked(dataSourceManager.getPool).mockResolvedValue({
      connect: vi.fn().mockResolvedValue(mockClient),
    } as any);

    const poller = new BatchDbPoller(emit);
    await poller.startForDisplay('disp-1', [BINDING]);
    poller.stopForDisplay('disp-1');

    expect(poller.activeGroupCount()).toBe(0);
  });
});
```

- [ ] **Step 2: Run to verify failure**

```bash
pnpm test tests/unit/batch-db-poller.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 3: Create src/lib/batch-db-poller.ts**

```ts
import { evaluate } from 'mathjs';
import { dataSourceManager } from './data-source-manager';

export interface TagBindingRow {
  tagId: string;
  dataSourceId: string;
  queryBuilder: {
    table: string;
    valueColumn: string;
    timeColumn: string;
    filterColumn: string;
    filterValue: string;
  };
  pollInterval: number;
  transform: { expression: string } | null;
}

export interface TagUpdate {
  tagId: string;
  value: unknown;
  timestamp: number;
  quality: 'good' | 'error';
}

interface PollGroup {
  dataSourceId: string;
  table: string;
  valueColumn: string;
  timeColumn: string;
  filterColumn: string;
  pollInterval: number;
  tags: Map<string, { filterValue: string; transform: { expression: string } | null }>;
}

export class BatchDbPoller {
  private groups = new Map<string, PollGroup>();
  private timers = new Map<string, ReturnType<typeof setInterval>>();
  private displayTags = new Map<string, string[]>();
  private cache = new Map<string, { value: unknown; timestamp: number; quality: 'good' | 'error' }>();

  constructor(private readonly emit: (update: TagUpdate) => void) {}

  async startForDisplay(displayId: string, bindings: TagBindingRow[]): Promise<void> {
    this.displayTags.set(displayId, bindings.map((b) => b.tagId));

    for (const b of bindings) {
      const key = `${b.dataSourceId}:${b.queryBuilder.table}:${b.pollInterval}`;
      if (!this.groups.has(key)) {
        this.groups.set(key, {
          dataSourceId: b.dataSourceId,
          table: b.queryBuilder.table,
          valueColumn: b.queryBuilder.valueColumn,
          timeColumn: b.queryBuilder.timeColumn,
          filterColumn: b.queryBuilder.filterColumn,
          pollInterval: b.pollInterval,
          tags: new Map(),
        });
      }
      this.groups.get(key)!.tags.set(b.tagId, {
        filterValue: b.queryBuilder.filterValue,
        transform: b.transform,
      });
    }

    for (const [key, group] of this.groups) {
      if (this.timers.has(key)) continue;
      await this.pollGroup(key, group);
      const timer = setInterval(() => this.pollGroup(key, group), group.pollInterval * 1000);
      this.timers.set(key, timer);
    }
  }

  stopForDisplay(displayId: string): void {
    const tagIds = this.displayTags.get(displayId) ?? [];
    this.displayTags.delete(displayId);

    for (const [key, group] of this.groups) {
      for (const tagId of tagIds) group.tags.delete(tagId);
      if (group.tags.size === 0) {
        this.groups.delete(key);
        const timer = this.timers.get(key);
        if (timer) { clearInterval(timer); this.timers.delete(key); }
      }
    }
  }

  getBatchUpdate(tagIds: string[]): TagUpdate[] {
    return tagIds.flatMap((id) => {
      const c = this.cache.get(id);
      return c ? [{ tagId: id, ...c }] : [];
    });
  }

  activeGroupCount(): number {
    return this.groups.size;
  }

  private async pollGroup(key: string, group: PollGroup): Promise<void> {
    const tagEntries = [...group.tags.entries()];
    if (!tagEntries.length) return;

    const filterValues = tagEntries.map(([, t]) => t.filterValue);

    try {
      const pool = await dataSourceManager.getPool(group.dataSourceId);
      const client = await pool.connect();
      try {
        await client.query('BEGIN READ ONLY');
        await client.query("SET LOCAL statement_timeout = '5000ms'");
        const result = await client.query(
          `SELECT DISTINCT ON (${group.filterColumn})
             ${group.filterColumn} AS filter_val,
             ${group.valueColumn} AS value
           FROM ${group.table}
           WHERE ${group.filterColumn} = ANY($1)
           ORDER BY ${group.filterColumn}, ${group.timeColumn} DESC`,
          [filterValues],
        );
        await client.query('COMMIT');

        for (const row of result.rows) {
          for (const [tagId, info] of group.tags) {
            if (info.filterValue !== row.filter_val) continue;
            let value: unknown = row.value;
            if (info.transform?.expression && typeof value === 'number') {
              try { value = evaluate(info.transform.expression, { value }); } catch { /* use raw */ }
            }
            const update: TagUpdate = { tagId, value, timestamp: Date.now(), quality: 'good' };
            this.cache.set(tagId, update);
            this.emit(update);
          }
        }
      } finally {
        client.release();
      }
    } catch {
      const ts = Date.now();
      for (const [tagId] of group.tags) {
        const update: TagUpdate = { tagId, value: null, timestamp: ts, quality: 'error' };
        this.cache.set(tagId, update);
        this.emit(update);
      }
    }
  }
}
```

- [ ] **Step 4: Run tests to verify pass**

```bash
pnpm test tests/unit/batch-db-poller.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/batch-db-poller.ts tests/unit/batch-db-poller.test.ts
git commit -m "feat: add BatchDbPoller with grouped polling and mathjs transforms"
```

---

## Task 10: Socket.io Server-Side Wiring

**Files:**
- Modify: `server.ts`

- [ ] **Step 1: Update server.ts**

Replace the `io.on('connection', ...)` block with:

```ts
import { getDb } from './src/lib/db/client';
import { tags as tagsTable, tagBindings } from './src/lib/db/schema';
import { eq, inArray } from 'drizzle-orm';
import { DataSourceManager } from './src/lib/data-source-manager';
import { BatchDbPoller } from './src/lib/batch-db-poller';
import type { TagBindingRow } from './src/lib/batch-db-poller';
```

Add these before `http.listen(...)`:

```ts
const dsManager = new DataSourceManager();
const poller = new BatchDbPoller((update) => {
  io.to(update.tagId).emit('tag_update', update);
});

async function loadBindingsForDisplay(displayId: string): Promise<TagBindingRow[]> {
  const db = getDb();
  const tagRows = await db.select({ id: tagsTable.id }).from(tagsTable).where(eq(tagsTable.displayId, displayId));
  if (!tagRows.length) return [];
  const tagIds = tagRows.map((t) => t.id);
  const bindings = await db.select().from(tagBindings).where(inArray(tagBindings.tagId, tagIds));
  return bindings.map((b) => ({
    tagId: b.tagId,
    dataSourceId: b.dataSourceId,
    queryBuilder: b.queryBuilder as TagBindingRow['queryBuilder'],
    pollInterval: b.pollInterval,
    transform: (b.transform as { expression: string } | null),
  }));
}
```

Replace the `io.on('connection', ...)` block:

```ts
io.on('connection', (socket) => {
  const userId = (socket.data as { userId: string; role: string }).userId;
  const role = (socket.data as { userId: string; role: string }).role;
  logger.debug({ sid: socket.id, userId }, 'socket connected');

  socket.on('subscribe', async ({ displayId }: { displayId: string }) => {
    if (!displayId) return;

    // Enforce DD15 display-level ACL
    try {
      const db = getDb();
      const { displayAccess, displays } = await import('./src/lib/db/schema');
      const [display] = await db.select({ id: displays.id }).from(displays).where(eq(displays.id, displayId)).limit(1);
      if (!display) return socket.emit('error', { message: 'display not found' });

      const accessRows = await db.select().from(displayAccess).where(eq(displayAccess.displayId, displayId));
      if (accessRows.length > 0 && role !== 'admin') {
        const allowed =
          accessRows.some((a) => a.accessType === 'all') ||
          accessRows.some((a) => a.accessType === 'user' && a.userId === userId);
        if (!allowed) return socket.emit('error', { message: 'access denied' });
      }
    } catch (err) {
      logger.error({ err }, 'ACL check failed');
      return;
    }

    socket.join(displayId);
    logger.debug({ sid: socket.id, displayId }, 'subscribed');

    try {
      const bindings = await loadBindingsForDisplay(displayId);
      if (bindings.length) {
        await poller.startForDisplay(displayId, bindings);
        const tagIds = bindings.map((b) => b.tagId);
        const batch = poller.getBatchUpdate(tagIds);
        if (batch.length) socket.emit('batch_update', { updates: batch });
      }
    } catch (err) {
      logger.error({ err, displayId }, 'subscribe failed');
    }
  });

  socket.on('unsubscribe', ({ displayId }: { displayId: string }) => {
    socket.leave(displayId);
    poller.stopForDisplay(displayId);
    logger.debug({ sid: socket.id, displayId }, 'unsubscribed');
  });

  socket.on('disconnect', () => {
    logger.debug({ sid: socket.id }, 'socket disconnected');
  });
});
```

Also update the BatchDbPoller emit to broadcast to the display room. Because we need to know which display a tag belongs to at emit time, change the emit approach:

Instead of `io.to(update.tagId)`, maintain a `tagToDisplay` map. Replace the poller construction:

```ts
const tagToDisplay = new Map<string, string>();

const poller = new BatchDbPoller((update) => {
  const displayId = tagToDisplay.get(update.tagId);
  if (displayId) io.to(displayId).emit('tag_update', update);
});
```

And in the `subscribe` handler, after `await poller.startForDisplay(...)`:

```ts
for (const b of bindings) tagToDisplay.set(b.tagId, displayId);
```

And in `unsubscribe`, after `poller.stopForDisplay(displayId)`:

```ts
for (const [tagId, did] of tagToDisplay) {
  if (did === displayId) tagToDisplay.delete(tagId);
}
```

- [ ] **Step 2: Manual end-to-end verification**

1. Start the server: `pnpm dev`
2. As admin, create a data source pointing at any accessible PostgreSQL database.
3. As designer, place a tag on a display and apply a binding (table/column/filter).
4. Click "Test" in the binding panel — verify a value or a clear error message appears.
5. Open the display as a viewer (separate incognito window). If the process DB is reachable, verify the tag shows a live numeric value that updates on the configured poll interval.
6. Check server logs for `subscribed` and any polling errors.

- [ ] **Step 3: Run the full test suite**

```bash
pnpm test
```

Expected: all tests PASS. Fix any regressions before committing.

- [ ] **Step 4: Commit**

```bash
git add server.ts
git commit -m "feat: wire BatchDbPoller + Socket.io subscribe/unsubscribe with display ACL"
```

---

## Self-Review Checklist

After completing all tasks, verify:

- [ ] `pnpm test` passes with zero failures
- [ ] `pnpm build` (or `pnpm typecheck` if available) shows no TypeScript errors
- [ ] Placing a tag on a canvas, configuring a binding, clicking Test, and seeing a value works end-to-end
- [ ] Reloading the page preserves tag position and binding config
- [ ] Dragging a tag and reloading confirms the new position persists
- [ ] The data sources admin page at `/admin/data-sources` is accessible to admins, redirect for non-admins
- [ ] `password_enc` never appears in any API response (check network tab)
- [ ] Deleting a data source that has bindings returns a 400, not a 500
