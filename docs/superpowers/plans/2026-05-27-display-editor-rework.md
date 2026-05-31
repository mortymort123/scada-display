# Display Editor Rework Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rework the display editor so new displays start with a blank 1920×1080 canvas; images (SVG/PNG/JPEG) are placed as regular canvas elements via an Image tool; and a settings panel controls canvas dimensions, display metadata, and the delete action.

**Architecture:** Images are stored as `display_elements` rows with `element_type: 'image'` and an `upload_id` FK to a new `display_uploads` table. `BackgroundNode` becomes a plain white canvas boundary. A new `ImageNode` React Flow node type handles image rendering and full interaction. The old layer/diagram upload flow is deprecated in-place with comments only.

**Tech Stack:** Next.js 15 App Router, React 19, `@xyflow/react` v12, Drizzle ORM, PostgreSQL, Vitest, Zod

---

## File Map

**Created:**
- `src/app/api/displays/[id]/uploads/route.ts` — POST (create upload record + write file)
- `src/app/api/displays/[id]/uploads/[uploadId]/route.ts` — GET (serve file), DELETE
- `src/app/displays/[slug]/canvas/nodes/ImageNode.tsx` — React Flow image element node
- `src/app/displays/[slug]/canvas/DisplaySettingsPanel.tsx` — settings side panel
- `tests/integration/display-uploads-api.test.ts` — upload endpoint tests
- `tests/unit/canvas/db-to-flow.test.ts` — mapping unit tests

**Modified:**
- `src/lib/db/schema.ts` — add `displayUploads` table, `uploadId` column on `displayElements`, comments
- `src/app/api/displays/route.ts` — POST sets default canvas size 1920×1080
- `src/app/api/displays/[id]/route.ts` — PUT accepts `canvasWidth`/`canvasHeight`
- `src/app/api/displays/[id]/elements/route.ts` — element schema and insert gain `uploadId`
- `src/app/displays/[slug]/canvas/nodes/BackgroundNode.tsx` — plain white rect, no image rendering
- `src/app/displays/[slug]/canvas/EditorToolbar.tsx` — add Image tool (`I` shortcut)
- `src/app/displays/[slug]/canvas/PropertyPanel.tsx` — show only z-index for image nodes
- `src/app/displays/[slug]/canvas/DiagramCanvas.tsx` — remove old props, add settingsOpen + Image tool handler
- `src/app/displays/[slug]/canvas/useCanvasSave.ts` — rename diagramWidth/Height → canvasWidth/Height; cast Node<any>
- `src/app/displays/[slug]/DisplayViewer.tsx` — remove SVG fetch and UploadArea, simplify
- `src/lib/canvas/db-to-flow.ts` — handle image element type, add `displayId` param
- `src/lib/canvas/flow-to-db.ts` — handle image node, add `uploadId` to payload
- `tests/integration/displays-api.test.ts` — add default canvas size + canvasWidth/Height tests
- `tests/integration/elements-api.test.ts` — add `uploadId` field test

**Deprecated (comment only, no logic changes):**
- `src/app/api/upload/diagram/route.ts`
- `src/app/api/uploads/[layerId]/route.ts`
- `src/app/api/displays/[id]/layers/route.ts`

---

## Task 1: DB schema — `display_uploads` table + `upload_id` column

**Files:**
- Modify: `src/lib/db/schema.ts`

- [ ] **Step 1: Add schema changes**

Open `src/lib/db/schema.ts`. Make these three edits:

**1a.** Add a deprecation comment above `displayLayers`:
```ts
/* DEPRECATED: superseded by display_uploads + ImageNode elements. Left in place for existing data. */
export const displayLayers = scadaApp.table('display_layers', {
```

**1b.** After the `displayLayers` export block and before `displayElements`, insert the new table (it must come before `displayElements` so the FK reference resolves):
```ts
export const displayUploads = scadaApp.table('display_uploads', {
  id: uuid('id').primaryKey().defaultRandom(),
  displayId: uuid('display_id')
    .references(() => displays.id, { onDelete: 'cascade' })
    .notNull(),
  fileId: varchar('file_id', { length: 255 }).notNull(),
  format: varchar('format', { length: 10 }).notNull(),
  width: integer('width'),
  height: integer('height'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type DisplayUpload = typeof displayUploads.$inferSelect;
export type NewDisplayUpload = typeof displayUploads.$inferInsert;
```

**1c.** Inside the `displayElements` table definition, add `uploadId` as the last column before `createdAt`:
```ts
  uploadId: uuid('upload_id').references(() => displayUploads.id, { onDelete: 'set null' }),
```

**1d.** Above `diagramWidth` and `diagramHeight` in the `displays` table, add a comment:
```ts
  /* repurposed as canvas dimensions — default 1920×1080 set on display creation */
  diagramWidth: integer('diagram_width'),
  diagramHeight: integer('diagram_height'),
```

- [ ] **Step 2: Generate Drizzle migration**

```bash
npx drizzle-kit generate
```

Expected: creates `drizzle/0003_<name>.sql` containing `CREATE TABLE "scada_app"."display_uploads"` and `ALTER TABLE "scada_app"."display_elements" ADD COLUMN "upload_id" uuid`.

- [ ] **Step 3: Apply migration to test DB**

```bash
TEST_DATABASE_URL=postgres://scada_app_user:scada_local_dev@localhost:5432/scada_test npx drizzle-kit migrate
```

Expected: `Applied 1 migrations` (or similar success output).

- [ ] **Step 4: Verify**

```bash
psql postgres://scada_app_user:scada_local_dev@localhost:5432/scada_test \
  -c "\d scada_app.display_uploads" \
  -c "\d scada_app.display_elements" | grep upload
```

Expected: `display_uploads` table columns visible; `display_elements` shows an `upload_id` column.

- [ ] **Step 5: Commit**

```bash
git add src/lib/db/schema.ts drizzle/
git commit -m "feat: add display_uploads table and upload_id to display_elements"
```

---

## Task 2: Upload API endpoints + tests

**Files:**
- Create: `src/app/api/displays/[id]/uploads/route.ts`
- Create: `src/app/api/displays/[id]/uploads/[uploadId]/route.ts`
- Create: `tests/integration/display-uploads-api.test.ts`

- [ ] **Step 1: Write failing tests**

Create `tests/integration/display-uploads-api.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { startTestDb } from '../helpers/db';
import { hashPassword } from '@/lib/password';

vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({ user: { id: 'placeholder', role: 'designer' } }),
}));

vi.mock('fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs/promises')>();
  return {
    ...actual,
    mkdir: vi.fn().mockResolvedValue(undefined),
    writeFile: vi.fn().mockResolvedValue(undefined),
    readFile: vi.fn().mockResolvedValue(
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect/></svg>'),
    ),
    unlink: vi.fn().mockResolvedValue(undefined),
  };
});

import { auth } from '@/lib/auth';
import { POST as uploadsPost } from '@/app/api/displays/[id]/uploads/route';
import { GET as uploadGet, DELETE as uploadDelete } from '@/app/api/displays/[id]/uploads/[uploadId]/route';

const VALID_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect/></svg>';

async function seedDesigner() {
  const { pool } = await startTestDb();
  const hash = await hashPassword('pw12345678');
  const username = `u_${Math.random().toString(36).slice(2, 8)}`;
  const { rows: [u] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.users (username, email, password_hash, role)
     VALUES ($1, $2, $3, 'designer') RETURNING id`,
    [username, `${username}@x.com`, hash],
  );
  vi.mocked(auth).mockResolvedValue({ user: { id: u.id, role: 'designer' } } as any);
  return u.id;
}

async function seedDisplay(userId: string) {
  const { pool } = await startTestDb();
  const slug = `d-${Math.random().toString(36).slice(2, 8)}`;
  const { rows: [d] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.displays (name, slug, created_by, updated_by, diagram_width, diagram_height)
     VALUES ('Test', $1, $2, $2, 1920, 1080) RETURNING id`,
    [slug, userId],
  );
  return d.id;
}

function ctx(id: string) { return { params: Promise.resolve({ id }) }; }
function ctxUpload(id: string, uploadId: string) { return { params: Promise.resolve({ id, uploadId }) }; }

function makeSvgReq(displayId: string, svg = VALID_SVG) {
  const form = new FormData();
  form.append('file', new File([svg], 'test.svg', { type: 'image/svg+xml' }));
  return new Request(`http://localhost/api/displays/${displayId}/uploads`, { method: 'POST', body: form });
}

describe('POST /api/displays/:id/uploads', () => {
  beforeEach(() => startTestDb());

  it('creates upload record and returns uploadId + dimensions', async () => {
    const userId = await seedDesigner();
    const displayId = await seedDisplay(userId);
    const res = await uploadsPost(makeSvgReq(displayId) as any, ctx(displayId));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toHaveProperty('uploadId');
    expect(body.format).toBe('svg');
    expect(body.width).toBe(800);
    expect(body.height).toBe(600);
  });

  it('returns 403 for viewer role', async () => {
    const { pool } = await startTestDb();
    const hash = await hashPassword('pw12345678');
    const { rows: [u] } = await pool.query<{ id: string }>(
      `INSERT INTO scada_app.users (username, email, password_hash, role)
       VALUES ('viewer1', 'v1@x.com', $1, 'viewer') RETURNING id`,
      [hash],
    );
    vi.mocked(auth).mockResolvedValueOnce({ user: { id: u.id, role: 'viewer' } } as any);
    const res = await uploadsPost(makeSvgReq('any') as any, ctx('any'));
    expect(res.status).toBe(403);
  });

  it('returns 400 for unsupported format', async () => {
    const userId = await seedDesigner();
    const displayId = await seedDisplay(userId);
    const form = new FormData();
    form.append('file', new File([Buffer.from([0x00, 0x01, 0x02])], 'bad.bin', { type: 'application/octet-stream' }));
    const req = new Request(`http://localhost/api/displays/${displayId}/uploads`, { method: 'POST', body: form });
    const res = await uploadsPost(req as any, ctx(displayId));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('unsupported_format');
  });

  it('returns 401 for unauthenticated', async () => {
    vi.mocked(auth).mockResolvedValueOnce(null as any);
    const res = await uploadsPost(makeSvgReq('any') as any, ctx('any'));
    expect(res.status).toBe(401);
  });
});

describe('GET /api/displays/:id/uploads/:uploadId', () => {
  beforeEach(() => startTestDb());

  it('returns 404 for unknown uploadId', async () => {
    await seedDesigner();
    const res = await uploadGet(
      new Request('http://localhost') as any,
      ctxUpload('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000001'),
    );
    expect(res.status).toBe(404);
  });
});

describe('DELETE /api/displays/:id/uploads/:uploadId', () => {
  beforeEach(() => startTestDb());

  it('returns 404 for unknown uploadId', async () => {
    await seedDesigner();
    const res = await uploadDelete(
      new Request('http://localhost') as any,
      ctxUpload('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000001'),
    );
    expect(res.status).toBe(404);
  });

  it('returns 403 for viewer', async () => {
    const { pool } = await startTestDb();
    const hash = await hashPassword('pw12345678');
    const { rows: [u] } = await pool.query<{ id: string }>(
      `INSERT INTO scada_app.users (username, email, password_hash, role)
       VALUES ('viewer2', 'v2@x.com', $1, 'viewer') RETURNING id`,
      [hash],
    );
    vi.mocked(auth).mockResolvedValueOnce({ user: { id: u.id, role: 'viewer' } } as any);
    const res = await uploadDelete(new Request('http://localhost') as any, ctxUpload('any', 'any'));
    expect(res.status).toBe(403);
  });
});
```

- [ ] **Step 2: Run tests — confirm they fail**

```bash
npx vitest run tests/integration/display-uploads-api.test.ts
```

Expected: import errors because the route files don't exist yet.

- [ ] **Step 3: Create POST route**

Create `src/app/api/displays/[id]/uploads/route.ts`:

```ts
import { randomUUID } from 'crypto';
import { mkdir, writeFile } from 'fs/promises';
import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/rbac';
import { getDb } from '@/lib/db/client';
import { displayUploads } from '@/lib/db/schema';
import { detectFormat, checkSize, extractSvgDimensions } from '@/lib/upload-validate';
import { sanitizeSvg, isSanitizedEmpty } from '@/lib/svg-sanitize';
import { fileIdToPath, getUploadDir } from '@/lib/upload-paths';

export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'designer')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  const { id: displayId } = await ctx.params;

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return Response.json({ error: 'invalid_form_data' }, { status: 400 });
  }

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return Response.json({ error: 'missing_file' }, { status: 400 });
  }

  const bytes = Buffer.from(await file.arrayBuffer());

  if (!checkSize(bytes.length)) {
    return Response.json({ error: 'file_too_large', maxMb: 20 }, { status: 400 });
  }

  const format = detectFormat(bytes);
  if (!format) {
    return Response.json({ error: 'unsupported_format' }, { status: 400 });
  }

  let width: number | null = null;
  let height: number | null = null;
  let fileContent: Buffer = bytes;

  if (format === 'svg') {
    const svgText = bytes.toString('utf8');
    const sanitized = sanitizeSvg(svgText);
    if (isSanitizedEmpty(sanitized)) {
      return Response.json({ error: 'svg_sanitization_failed' }, { status: 400 });
    }
    fileContent = Buffer.from(sanitized, 'utf8');
    const dims = extractSvgDimensions(sanitized);
    width = dims.width;
    height = dims.height;
  } else {
    try {
      const { default: sharp } = await import('sharp');
      const meta = await sharp(bytes).metadata();
      width = meta.width ?? null;
      height = meta.height ?? null;
    } catch {
      // dimensions optional — proceed without them
    }
  }

  const fileId = randomUUID();
  const filePath = fileIdToPath(fileId, format);

  await mkdir(getUploadDir(), { recursive: true });
  await writeFile(filePath, fileContent);

  const db = getDb();
  const [record] = await db
    .insert(displayUploads)
    .values({ displayId, fileId, format, width, height })
    .returning();

  return Response.json({ uploadId: record.id, format, width, height }, { status: 201 });
}
```

- [ ] **Step 4: Create GET + DELETE route**

Create `src/app/api/displays/[id]/uploads/[uploadId]/route.ts`:

```ts
import { readFile, unlink } from 'fs/promises';
import { and, eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/rbac';
import { getDb } from '@/lib/db/client';
import { displayUploads } from '@/lib/db/schema';
import { sanitizeSvg } from '@/lib/svg-sanitize';
import { fileIdToPath } from '@/lib/upload-paths';

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string; uploadId: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });

  const { id: displayId, uploadId } = await ctx.params;
  const db = getDb();

  const [record] = await db
    .select()
    .from(displayUploads)
    .where(and(eq(displayUploads.id, uploadId), eq(displayUploads.displayId, displayId)))
    .limit(1);

  if (!record) return Response.json({ error: 'not_found' }, { status: 404 });

  const filePath = fileIdToPath(record.fileId, record.format);
  let fileBytes: Buffer;
  try {
    fileBytes = await readFile(filePath);
  } catch {
    return Response.json({ error: 'file_not_found' }, { status: 404 });
  }

  if (record.format === 'svg') {
    const sanitized = sanitizeSvg(fileBytes.toString('utf8'));
    return new Response(sanitized, {
      headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'private, max-age=3600' },
    });
  }

  const contentType = record.format === 'png' ? 'image/png' : 'image/jpeg';
  return new Response(fileBytes, {
    headers: { 'Content-Type': contentType, 'Cache-Control': 'private, max-age=3600' },
  });
}

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string; uploadId: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'designer')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  const { id: displayId, uploadId } = await ctx.params;
  const db = getDb();

  const [record] = await db
    .delete(displayUploads)
    .where(and(eq(displayUploads.id, uploadId), eq(displayUploads.displayId, displayId)))
    .returning();

  if (!record) return Response.json({ error: 'not_found' }, { status: 404 });

  const filePath = fileIdToPath(record.fileId, record.format);
  try {
    await unlink(filePath);
  } catch {
    // file already gone — not an error
  }

  return new Response(null, { status: 204 });
}
```

- [ ] **Step 5: Run tests**

```bash
npx vitest run tests/integration/display-uploads-api.test.ts
```

Expected: all tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/app/api/displays/[id]/uploads/ tests/integration/display-uploads-api.test.ts
git commit -m "feat: add display upload endpoints (POST, GET, DELETE)"
```

---

## Task 3: Display API and elements API updates

**Files:**
- Modify: `src/app/api/displays/route.ts`
- Modify: `src/app/api/displays/[id]/route.ts`
- Modify: `src/app/api/displays/[id]/elements/route.ts`
- Modify: `tests/integration/displays-api.test.ts`
- Modify: `tests/integration/elements-api.test.ts`

- [ ] **Step 1: Write failing tests for displays API**

Open `tests/integration/displays-api.test.ts`. Import the `PUT` handler if not already imported. Add these tests (check what helpers like `seedUser`/`seedDisplay`/`ctx` are already defined in the file and reuse them):

```ts
// Inside or after the existing POST /api/displays describe block:
it('POST sets diagram_width=1920 and diagram_height=1080 by default', async () => {
  await seedUser('designer');  // use the existing seedUser helper
  const res = await POST(
    new Request('http://localhost/api/displays', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Canvas Size Default Test' }),
    }) as any,
  );
  expect(res.status).toBe(201);
  const body = await res.json();
  expect(body.diagramWidth).toBe(1920);
  expect(body.diagramHeight).toBe(1080);
});

// Inside or after the existing PUT /api/displays/:id describe block:
it('PUT updates canvasWidth and canvasHeight', async () => {
  const userId = await seedUser('designer');
  const displayId = await seedDisplay(userId);
  const res = await PUT(
    new Request(`http://localhost/api/displays/${displayId}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ canvasWidth: 2560, canvasHeight: 1440 }),
    }) as any,
    ctx(displayId),
  );
  expect(res.status).toBe(200);
  const body = await res.json();
  expect(body.diagramWidth).toBe(2560);
  expect(body.diagramHeight).toBe(1440);
});

it('PUT rejects canvasWidth below 100', async () => {
  const userId = await seedUser('designer');
  const displayId = await seedDisplay(userId);
  const res = await PUT(
    new Request(`http://localhost/api/displays/${displayId}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ canvasWidth: 50 }),
    }) as any,
    ctx(displayId),
  );
  expect(res.status).toBe(400);
});
```

- [ ] **Step 2: Run to confirm they fail**

```bash
npx vitest run tests/integration/displays-api.test.ts
```

Expected: the three new tests fail.

- [ ] **Step 3: Update `POST /api/displays` to set default canvas size**

In `src/app/api/displays/route.ts`, find the `db.insert(displays).values(...)` call and add the two canvas dimension defaults:

```ts
    const [created] = await db
      .insert(displays)
      .values({
        name,
        slug,
        description: description ?? null,
        displayGroup: displayGroup ?? null,
        diagramWidth: 1920,
        diagramHeight: 1080,
        createdBy: session.user.id,
        updatedBy: session.user.id,
      })
      .returning();
```

- [ ] **Step 4: Update `PUT /api/displays/:id` to accept canvas dimensions**

In `src/app/api/displays/[id]/route.ts`, replace `UpdateBody` with:

```ts
const UpdateBody = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().optional(),
  displayGroup: z.string().max(255).optional(),
  sortOrder: z.number().int().optional(),
  slug: z.string().regex(/^[a-z0-9-]+$/).optional(),
  canvasWidth: z.number().int().min(100).max(10000).optional(),
  canvasHeight: z.number().int().min(100).max(10000).optional(),
});
```

And replace the `db.update(displays).set(...)` section with:

```ts
  const { canvasWidth, canvasHeight, ...rest } = parsed.data;
  const updatePayload = {
    ...rest,
    ...(canvasWidth !== undefined && { diagramWidth: canvasWidth }),
    ...(canvasHeight !== undefined && { diagramHeight: canvasHeight }),
    updatedBy: session.user.id,
    updatedAt: new Date(),
  };

  const db = getDb();
  try {
    const [updated] = await db
      .update(displays)
      .set(updatePayload)
      .where(eq(displays.id, id))
      .returning();
    if (!updated) return Response.json({ error: 'not_found' }, { status: 404 });
    return Response.json(updated);
  } catch (e: unknown) {
    if (e && typeof e === 'object' && 'code' in e && (e as { code: string }).code === '23505') {
      return Response.json({ error: 'slug_taken' }, { status: 409 });
    }
    throw e;
  }
```

- [ ] **Step 5: Write failing test for elements API**

Open `tests/integration/elements-api.test.ts`. Add a constant and a test:

```ts
const IMAGE_ELEMENT = {
  id: '55555555-5555-5555-5555-555555555555',
  elementType: 'image',
  x: 0, y: 0, width: 100, height: 100,
  zIndex: 1, label: null, style: { format: 'svg' },
  uploadId: null,
};
```

Inside the existing `describe('PUT /api/displays/:id/elements', ...)` block:

```ts
  it('accepts image element with uploadId null', async () => {
    const userId = await seedUser();
    const displayId = await seedDisplay(userId);
    await PUT(putReq(displayId, { elements: [IMAGE_ELEMENT], connectors: [] }), ctx(displayId));
    const getRes = await GET(new Request('http://localhost') as any, ctx(displayId));
    const body = await getRes.json();
    expect(body.elements[0].elementType).toBe('image');
    expect(body.elements[0].uploadId).toBeNull();
  });
```

- [ ] **Step 6: Run to confirm it fails**

```bash
npx vitest run tests/integration/elements-api.test.ts
```

Expected: the new image element test fails (schema validation rejects `uploadId`).

- [ ] **Step 7: Update elements route to accept and persist `uploadId`**

In `src/app/api/displays/[id]/elements/route.ts`:

Add `uploadId` to `elementSchema`:
```ts
const elementSchema = z.object({
  id: z.string().uuid(),
  elementType: z.string().max(50),
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().positive(),
  height: z.number().finite().positive(),
  zIndex: z.number().int().min(1),
  label: z.string().nullable(),
  style: styleSchema.default({}),
  uploadId: z.string().uuid().nullable().optional(),
});
```

In the `tx.insert(displayElements).values(...)` mapping, add `uploadId`:
```ts
        body.elements.map((el) => ({
          id: el.id,
          displayId: id,
          elementType: el.elementType,
          x: el.x,
          y: el.y,
          width: el.width,
          height: el.height,
          zIndex: el.zIndex,
          label: el.label,
          style: el.style,
          uploadId: el.uploadId ?? null,
        })),
```

- [ ] **Step 8: Run all updated tests**

```bash
npx vitest run tests/integration/displays-api.test.ts tests/integration/elements-api.test.ts
```

Expected: all tests pass.

- [ ] **Step 9: Commit**

```bash
git add src/app/api/displays/route.ts src/app/api/displays/[id]/route.ts \
  src/app/api/displays/[id]/elements/route.ts \
  tests/integration/displays-api.test.ts tests/integration/elements-api.test.ts
git commit -m "feat: default canvas 1920x1080, canvasWidth/Height in PUT, uploadId in elements"
```

---

## Task 4: Deprecation comments on old upload routes

**Files:**
- Modify: `src/app/api/upload/diagram/route.ts`
- Modify: `src/app/api/uploads/[layerId]/route.ts`
- Modify: `src/app/api/displays/[id]/layers/route.ts`

- [ ] **Step 1: Add `// DEPRECATED` comment at the top of each file**

At the top of `src/app/api/upload/diagram/route.ts` (after any `'use server'` or blank lines, before the first import):
```ts
// DEPRECATED: Use POST /api/displays/:id/uploads instead. Left in place for existing integrations.
```

At the top of `src/app/api/uploads/[layerId]/route.ts`:
```ts
// DEPRECATED: Use GET /api/displays/:id/uploads/:uploadId instead. Left in place for existing data.
```

At the top of `src/app/api/displays/[id]/layers/route.ts`:
```ts
// DEPRECATED: display_layers are no longer created by the UI. Left in place for existing data.
```

- [ ] **Step 2: Commit**

```bash
git add src/app/api/upload/diagram/route.ts \
  "src/app/api/uploads/[layerId]/route.ts" \
  "src/app/api/displays/[id]/layers/route.ts"
git commit -m "chore: mark old upload and layers routes as deprecated"
```

---

## Task 5: Rework `BackgroundNode` to plain canvas boundary

**Files:**
- Modify: `src/app/displays/[slug]/canvas/nodes/BackgroundNode.tsx`

- [ ] **Step 1: Replace the full file**

```ts
'use client';
import { type NodeProps } from '@xyflow/react';

export interface BackgroundNodeData {
  canvasWidth: number;
  canvasHeight: number;
  [key: string]: unknown;
}

export function BackgroundNode({ data }: NodeProps) {
  const { canvasWidth, canvasHeight } = data as BackgroundNodeData;
  return (
    <div
      style={{
        width: canvasWidth,
        height: canvasHeight,
        backgroundColor: '#ffffff',
        userSelect: 'none',
        pointerEvents: 'none',
      }}
    />
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add src/app/displays/[slug]/canvas/nodes/BackgroundNode.tsx
git commit -m "refactor: BackgroundNode becomes plain white canvas boundary"
```

---

## Task 6: Create `ImageNode`

**Files:**
- Create: `src/app/displays/[slug]/canvas/nodes/ImageNode.tsx`

- [ ] **Step 1: Create the file**

```ts
'use client';
import { useEffect, useState } from 'react';
import { type NodeProps, NodeResizer } from '@xyflow/react';

export interface ImageNodeData {
  uploadId: string | null;
  format: string;
  displayId: string;
  [key: string]: unknown;
}

export function ImageNode({ data, selected }: NodeProps) {
  const { uploadId, format, displayId } = data as ImageNodeData;
  const [svgContent, setSvgContent] = useState<string | null>(null);
  const [error, setError] = useState(false);

  const src = uploadId
    ? `/api/displays/${displayId}/uploads/${uploadId}`
    : null;

  useEffect(() => {
    if (!src || format !== 'svg') return;
    setSvgContent(null);
    setError(false);
    fetch(src)
      .then((r) => {
        if (!r.ok) { setError(true); return null; }
        return r.text();
      })
      .then((text) => { if (text) setSvgContent(text); })
      .catch(() => setError(true));
  }, [src, format]);

  if (!src || error) {
    return (
      <div className="relative w-full h-full">
        <NodeResizer isVisible={selected} minWidth={20} minHeight={20} />
        <div className="flex w-full h-full items-center justify-center bg-gray-100 text-gray-400 text-xs">
          Image unavailable
        </div>
      </div>
    );
  }

  if (format === 'svg') {
    return (
      <div className="relative w-full h-full overflow-hidden">
        <NodeResizer isVisible={selected} minWidth={20} minHeight={20} />
        {svgContent ? (
          <div
            className="absolute inset-0"
            // SVG is re-sanitized at serve time before reaching this component
            dangerouslySetInnerHTML={{ __html: svgContent }}
          />
        ) : (
          <div className="flex w-full h-full items-center justify-center bg-gray-50 text-gray-300 text-xs">
            Loading…
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="relative w-full h-full overflow-hidden">
      <NodeResizer isVisible={selected} minWidth={20} minHeight={20} />
      <img
        src={src}
        alt=""
        className="absolute inset-0 w-full h-full object-contain"
        draggable={false}
        onError={() => setError(true)}
      />
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add src/app/displays/[slug]/canvas/nodes/ImageNode.tsx
git commit -m "feat: add ImageNode for image canvas elements"
```

---

## Task 7: Update `db-to-flow` and `flow-to-db` + unit tests

**Files:**
- Modify: `src/lib/canvas/db-to-flow.ts`
- Modify: `src/lib/canvas/flow-to-db.ts`
- Create: `tests/unit/canvas/db-to-flow.test.ts`

- [ ] **Step 1: Write failing unit tests**

Create directory if needed: `mkdir -p tests/unit/canvas`

Create `tests/unit/canvas/db-to-flow.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { dbElementToNode } from '@/lib/canvas/db-to-flow';
import { nodeToDbElement } from '@/lib/canvas/flow-to-db';

const CW = 1920;
const CH = 1080;
const DID = 'display-uuid-1';

const BASE_EL = {
  displayId: DID,
  x: 0, y: 0, width: 100, height: 100,
  zIndex: 1, label: null, uploadId: null,
  createdAt: new Date(), updatedAt: new Date(),
};

describe('dbElementToNode — image', () => {
  it('maps element_type:image to type:image with correct data', () => {
    const el = { ...BASE_EL, id: 'img-1', elementType: 'image', style: { format: 'svg' }, uploadId: 'upload-1' };
    const node = dbElementToNode(el as any, CW, CH, DID);
    expect(node.type).toBe('image');
    expect((node.data as any).uploadId).toBe('upload-1');
    expect((node.data as any).format).toBe('svg');
    expect((node.data as any).displayId).toBe(DID);
  });

  it('handles null uploadId gracefully', () => {
    const el = { ...BASE_EL, id: 'img-2', elementType: 'image', style: { format: 'png' }, uploadId: null };
    const node = dbElementToNode(el as any, CW, CH, DID);
    expect(node.type).toBe('image');
    expect((node.data as any).uploadId).toBeNull();
  });
});

describe('dbElementToNode — shape (regression)', () => {
  it('still maps rect to type:shape with correct data', () => {
    const el = { ...BASE_EL, id: 'rect-1', elementType: 'rect', style: { fill: '#eee' }, label: 'Tank', uploadId: null };
    const node = dbElementToNode(el as any, CW, CH, DID);
    expect(node.type).toBe('shape');
    expect((node.data as any).shapeType).toBe('rect');
    expect((node.data as any).label).toBe('Tank');
  });
});

describe('nodeToDbElement — image node', () => {
  it('maps ImageNode to db payload with uploadId and style.format', () => {
    const node = {
      id: 'img-1', type: 'image',
      position: { x: 0, y: 0 },
      data: { uploadId: 'upload-1', format: 'svg', displayId: DID },
      zIndex: 2,
      style: { width: 960, height: 540 },
    };
    const payload = nodeToDbElement(node as any, CW, CH);
    expect(payload.elementType).toBe('image');
    expect(payload.uploadId).toBe('upload-1');
    expect(payload.label).toBeNull();
    expect(payload.style).toEqual({ format: 'svg' });
    expect(payload.zIndex).toBe(2);
  });
});

describe('nodeToDbElement — shape node (regression)', () => {
  it('maps ShapeNode to db payload with null uploadId', () => {
    const node = {
      id: 'rect-1', type: 'shape',
      position: { x: 192, y: 108 },
      data: { shapeType: 'rect', label: 'Tank', style: { fill: '#eee' } },
      zIndex: 1,
      style: { width: 200, height: 100 },
    };
    const payload = nodeToDbElement(node as any, CW, CH);
    expect(payload.elementType).toBe('rect');
    expect(payload.uploadId).toBeNull();
    expect(payload.label).toBe('Tank');
  });
});
```

- [ ] **Step 2: Run to confirm they fail**

```bash
npx vitest run tests/unit/canvas/db-to-flow.test.ts
```

Expected: fails — `dbElementToNode` doesn't accept `displayId`, doesn't handle image type.

- [ ] **Step 3: Replace `src/lib/canvas/db-to-flow.ts`**

```ts
import type { Node, Edge } from '@xyflow/react';
import type { DisplayElement, DisplayConnector } from '@/lib/db/schema';
import { percentToPixels, pctWidthToPixels, pctHeightToPixels } from './percent-convert';

export interface ElementNodeData {
  label: string | null;
  style: Record<string, unknown>;
  shapeType: string;
  [key: string]: unknown;
}

export interface ImageNodeData {
  uploadId: string | null;
  format: string;
  displayId: string;
  [key: string]: unknown;
}

export function dbElementToNode(
  el: DisplayElement,
  canvasWidth: number,
  canvasHeight: number,
  displayId: string,
): Node {
  const position = percentToPixels(el.x, el.y, canvasWidth, canvasHeight);
  const w = pctWidthToPixels(el.width, canvasWidth);
  const h = pctHeightToPixels(el.height, canvasHeight);

  if (el.elementType === 'image') {
    const style = (el.style as Record<string, unknown>) ?? {};
    return {
      id: el.id,
      type: 'image',
      position,
      data: {
        uploadId: el.uploadId ?? null,
        format: (style.format as string) ?? 'svg',
        displayId,
      } satisfies ImageNodeData,
      zIndex: el.zIndex,
      style: { width: w, height: h },
    };
  }

  return {
    id: el.id,
    type: 'shape',
    position,
    data: {
      label: el.label ?? null,
      style: (el.style as Record<string, unknown>) ?? {},
      shapeType: el.elementType,
    } satisfies ElementNodeData,
    zIndex: el.zIndex,
    style: { width: w, height: h },
  };
}

export function dbConnectorToEdge(conn: DisplayConnector): Edge {
  return {
    id: conn.id,
    source: conn.sourceId,
    target: conn.targetId,
    sourceHandle: conn.sourceHandle ?? undefined,
    targetHandle: conn.targetHandle ?? undefined,
    label: conn.label ?? undefined,
    data: { style: (conn.style as Record<string, unknown>) ?? {} },
  };
}
```

- [ ] **Step 4: Replace `src/lib/canvas/flow-to-db.ts`**

```ts
import type { Node, Edge } from '@xyflow/react';
import { pixelsToPercent, pixelWidthToPct, pixelHeightToPct } from './percent-convert';
import type { ElementNodeData, ImageNodeData } from './db-to-flow';

export interface DbElementPayload {
  id: string;
  elementType: string;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  label: string | null;
  style: Record<string, unknown>;
  uploadId: string | null;
}

export interface DbConnectorPayload {
  id: string;
  sourceId: string;
  targetId: string;
  sourceHandle: string | null;
  targetHandle: string | null;
  label: string | null;
  style: Record<string, unknown>;
}

export function nodeToDbElement(
  node: Node,
  canvasWidth: number,
  canvasHeight: number,
): DbElementPayload {
  const w = typeof node.style?.width === 'number' ? node.style.width : 120;
  const h = typeof node.style?.height === 'number' ? node.style.height : 80;
  const pct = pixelsToPercent(node.position.x, node.position.y, canvasWidth, canvasHeight);

  if (node.type === 'image') {
    const data = node.data as ImageNodeData;
    return {
      id: node.id,
      elementType: 'image',
      x: pct.x,
      y: pct.y,
      width: pixelWidthToPct(w, canvasWidth),
      height: pixelHeightToPct(h, canvasHeight),
      zIndex: node.zIndex ?? 1,
      label: null,
      style: { format: data.format ?? 'svg' },
      uploadId: data.uploadId ?? null,
    };
  }

  const data = node.data as ElementNodeData;
  return {
    id: node.id,
    elementType: data.shapeType,
    x: pct.x,
    y: pct.y,
    width: pixelWidthToPct(w, canvasWidth),
    height: pixelHeightToPct(h, canvasHeight),
    zIndex: node.zIndex ?? 1,
    label: data.label ?? null,
    style: data.style ?? {},
    uploadId: null,
  };
}

export function edgeToDbConnector(edge: Edge): DbConnectorPayload {
  return {
    id: edge.id,
    sourceId: edge.source,
    targetId: edge.target,
    sourceHandle: edge.sourceHandle ?? null,
    targetHandle: edge.targetHandle ?? null,
    label: typeof edge.label === 'string' ? edge.label : null,
    style: (edge.data as { style?: Record<string, unknown> })?.style ?? {},
  };
}
```

- [ ] **Step 5: Run unit tests**

```bash
npx vitest run tests/unit/canvas/db-to-flow.test.ts
```

Expected: all 4 tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/lib/canvas/db-to-flow.ts src/lib/canvas/flow-to-db.ts tests/unit/canvas/
git commit -m "feat: db-to-flow and flow-to-db handle image element type"
```

---

## Task 8: Add Image tool to `EditorToolbar`

**Files:**
- Modify: `src/app/displays/[slug]/canvas/EditorToolbar.tsx`

- [ ] **Step 1: Replace the full file**

```ts
'use client';
import { useEffect, useRef, useState } from 'react';
import { SHAPE_TYPES, SHAPE_LABELS, type ShapeType } from '@/lib/canvas/shape-paths';
import type { SaveStatus } from './useCanvasSave';

export type ActiveTool = 'select' | 'connector' | 'delete' | 'image' | ShapeType;

interface EditorToolbarProps {
  activeTool: ActiveTool;
  onToolChange: (tool: ActiveTool) => void;
  saveStatus: SaveStatus;
  uploadStatus: 'idle' | 'uploading' | 'error';
  onImagePicked: (file: File) => void;
}

export function EditorToolbar({
  activeTool,
  onToolChange,
  saveStatus,
  uploadStatus,
  onImagePicked,
}: EditorToolbarProps) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'v' || e.key === 'V') onToolChange('select');
      if (e.key === 'l' || e.key === 'L') onToolChange('connector');
      if (e.key === 'd' || e.key === 'D') onToolChange('delete');
      if (e.key === 'i' || e.key === 'I') onToolChange('image');
      if (e.key === 's' || e.key === 'S') setPaletteOpen((o) => !o);
      if (e.key === 'Escape') { onToolChange('select'); setPaletteOpen(false); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onToolChange]);

  // Open file picker whenever image tool is activated
  useEffect(() => {
    if (activeTool === 'image') {
      fileInputRef.current?.click();
    }
  }, [activeTool]);

  const isShape = SHAPE_TYPES.includes(activeTool as ShapeType);

  const statusLabel = (() => {
    if (uploadStatus === 'uploading') return 'Uploading…';
    if (uploadStatus === 'error') return 'Upload failed';
    const map: Record<SaveStatus, string> = {
      idle: '', saving: 'Saving…', saved: 'Saved', error: 'Error — click to retry',
    };
    return map[saveStatus];
  })();

  return (
    <div className="absolute left-3 top-1/2 z-50 -translate-y-1/2 flex flex-col gap-1">
      {/* Select */}
      <ToolButton label="Select" shortcut="V" active={activeTool === 'select'}
        onClick={() => { onToolChange('select'); setPaletteOpen(false); }}>
        ↖
      </ToolButton>

      {/* Shapes */}
      <div className="relative">
        <ToolButton label="Shapes" shortcut="S" active={isShape || paletteOpen}
          onClick={() => setPaletteOpen((o) => !o)}>
          ⬜
        </ToolButton>
        {paletteOpen && (
          <div className="absolute left-12 top-0 z-50 w-64 rounded-lg border bg-white shadow-lg p-2">
            <div className="grid grid-cols-4 gap-1">
              {SHAPE_TYPES.map((type) => (
                <button key={type}
                  onClick={() => { onToolChange(type); setPaletteOpen(false); }}
                  className={`rounded px-1 py-1.5 text-xs text-center transition-colors hover:bg-blue-50 ${
                    activeTool === type ? 'bg-blue-100 text-blue-700' : 'text-gray-700'
                  }`}>
                  {SHAPE_LABELS[type]}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Connector */}
      <ToolButton label="Connector" shortcut="L" active={activeTool === 'connector'}
        onClick={() => { onToolChange('connector'); setPaletteOpen(false); }}>
        —
      </ToolButton>

      {/* Delete */}
      <ToolButton label="Delete" shortcut="D" active={activeTool === 'delete'}
        onClick={() => { onToolChange('delete'); setPaletteOpen(false); }}>
        ✕
      </ToolButton>

      {/* Image */}
      <ToolButton label="Image" shortcut="I" active={activeTool === 'image'}
        onClick={() => { onToolChange('image'); setPaletteOpen(false); }}>
        ▣
      </ToolButton>

      <input
        ref={fileInputRef}
        type="file"
        accept=".svg,.png,.jpg,.jpeg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) { onImagePicked(f); e.target.value = ''; }
          onToolChange('select');
        }}
      />

      {statusLabel && (
        <span className={`mt-1 text-center text-xs whitespace-nowrap ${
          uploadStatus === 'error' ? 'text-red-500' : 'text-gray-500'
        }`}>
          {statusLabel}
        </span>
      )}
    </div>
  );
}

function ToolButton({
  children, label, shortcut, active, onClick,
}: {
  children: React.ReactNode;
  label: string;
  shortcut: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      title={`${label} (${shortcut})`}
      onClick={onClick}
      className={`w-10 h-10 rounded-lg text-sm font-medium transition-colors flex items-center justify-center shadow-sm border ${
        active
          ? 'bg-blue-600 text-white border-blue-700'
          : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
      }`}
    >
      {children}
    </button>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add src/app/displays/[slug]/canvas/EditorToolbar.tsx
git commit -m "feat: add Image tool to EditorToolbar"
```

---

## Task 9: Update `PropertyPanel` for image nodes

**Files:**
- Modify: `src/app/displays/[slug]/canvas/PropertyPanel.tsx`

- [ ] **Step 1: Update panel title and conditionally hide shape-specific fields**

In `src/app/displays/[slug]/canvas/PropertyPanel.tsx`, make two edits:

**Edit 1** — Update the panel title:
```tsx
      <h3 className="font-semibold text-gray-700 text-sm">
        {selectedNode?.type === 'image' ? 'Image' : selectedNode ? 'Shape' : 'Connector'}
      </h3>
```

**Edit 2** — Wrap all shape-only fields (Label, Fill, Stroke, Stroke width, Opacity, Font size) in a conditional that skips them for image nodes. The Z-index field stays outside this conditional so it renders for all node types. Replace the `{selectedNode && (...)}` block with:

```tsx
      {selectedNode && (
        <>
          {selectedNode.type !== 'image' && (
            <>
              <Field label="Label">
                <input
                  type="text"
                  value={(selectedNode.data as ElementNodeData).label ?? ''}
                  onChange={(e) => updateNodeData('label', e.target.value)}
                  className="w-full rounded border border-gray-200 px-2 py-1 text-xs"
                />
              </Field>

              <Field label="Fill">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={fillForColorInput}
                    onChange={(e) => updateNodeStyle('fill', e.target.value)}
                    className="w-7 h-7 cursor-pointer rounded border border-gray-200"
                  />
                  <button
                    onClick={() => updateNodeStyle('fill', 'transparent')}
                    className="text-gray-500 hover:text-gray-700 text-xs"
                  >
                    None
                  </button>
                </div>
              </Field>

              <Field label="Stroke">
                <input
                  type="color"
                  value={(nodeStyle.stroke as string) ?? '#374151'}
                  onChange={(e) => updateNodeStyle('stroke', e.target.value)}
                  className="w-7 h-7 cursor-pointer rounded border border-gray-200"
                />
              </Field>

              <Field label="Stroke width">
                <input
                  type="number"
                  min={0.5} max={10} step={0.5}
                  value={(nodeStyle.strokeWidth as number) ?? 1.5}
                  onChange={(e) => updateNodeStyle('strokeWidth', Number(e.target.value))}
                  className="w-16 rounded border border-gray-200 px-2 py-1 text-xs"
                />
              </Field>

              <Field label="Opacity">
                <input
                  type="range"
                  min={0} max={1} step={0.05}
                  value={(nodeStyle.opacity as number) ?? 1}
                  onChange={(e) => updateNodeStyle('opacity', Number(e.target.value))}
                  className="w-full"
                />
              </Field>

              <Field label="Font size">
                <input
                  type="number"
                  min={8} max={72} step={1}
                  value={(nodeStyle.fontSize as number) ?? 12}
                  onChange={(e) => updateNodeStyle('fontSize', Number(e.target.value))}
                  className="w-16 rounded border border-gray-200 px-2 py-1 text-xs"
                />
              </Field>
            </>
          )}

          <Field label="Z-index">
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={1}
                value={selectedNode.zIndex ?? 1}
                onChange={(e) => updateNodeZIndex(Number(e.target.value))}
                className="w-14 rounded border border-gray-200 px-2 py-1 text-xs"
              />
              <button onClick={bringToFront} className="rounded border border-gray-200 px-1.5 py-1 hover:bg-gray-50" title="Bring to Front">▲</button>
              <button onClick={sendToBack} className="rounded border border-gray-200 px-1.5 py-1 hover:bg-gray-50" title="Send to Back">▼</button>
            </div>
          </Field>
        </>
      )}
```

- [ ] **Step 2: Commit**

```bash
git add src/app/displays/[slug]/canvas/PropertyPanel.tsx
git commit -m "feat: PropertyPanel shows only z-index controls for image nodes"
```

---

## Task 10: Create `DisplaySettingsPanel`

**Files:**
- Create: `src/app/displays/[slug]/canvas/DisplaySettingsPanel.tsx`

- [ ] **Step 1: Create the file**

```tsx
'use client';
import { useState } from 'react';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

interface DisplaySettingsPanelProps {
  displayId: string;
  displayName: string;
  description: string;
  canvasWidth: number;
  canvasHeight: number;
  userRole: string;
  onClose: () => void;
  onSaved: (updates: { name: string; description: string; canvasWidth: number; canvasHeight: number }) => void;
  onDeleted: () => void;
}

export function DisplaySettingsPanel({
  displayId,
  displayName,
  description,
  canvasWidth,
  canvasHeight,
  userRole,
  onClose,
  onSaved,
  onDeleted,
}: DisplaySettingsPanelProps) {
  const [name, setName] = useState(displayName);
  const [desc, setDesc] = useState(description);
  const [width, setWidth] = useState(String(canvasWidth));
  const [height, setHeight] = useState(String(canvasHeight));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const isAdmin = userRole === 'admin';

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const w = parseInt(width, 10);
    const h = parseInt(height, 10);
    if (isNaN(w) || w < 100 || w > 10000) { setError('Width must be between 100 and 10,000'); return; }
    if (isNaN(h) || h < 100 || h > 10000) { setError('Height must be between 100 and 10,000'); return; }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/displays/${displayId}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, description: desc || undefined, canvasWidth: w, canvasHeight: h }),
      });
      if (!res.ok) { setError('Failed to save settings'); return; }
      onSaved({ name, description: desc, canvasWidth: w, canvasHeight: h });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/displays/${displayId}`, { method: 'DELETE' });
      if (res.status === 204 || res.status === 404) { onDeleted(); return; }
      setDeleteError('Failed to delete display — please try again');
    } catch {
      setDeleteError('Failed to delete display — please try again');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="absolute right-0 top-0 h-full w-72 border-l bg-white shadow-lg z-50 flex flex-col">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <h2 className="font-semibold text-sm">Display Settings</h2>
        <button
          onClick={onClose}
          className="text-gray-400 hover:text-gray-700 text-xl leading-none"
          aria-label="Close settings"
        >
          ×
        </button>
      </div>

      <form onSubmit={handleSave} className="flex flex-col gap-3 p-4 flex-1 overflow-y-auto">
        <div className="space-y-1">
          <label className="text-xs text-gray-500">Name</label>
          <Input value={name} onChange={(e) => setName(e.target.value)} required />
        </div>

        <div className="space-y-1">
          <label className="text-xs text-gray-500">Description</label>
          <textarea
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            rows={2}
            className="w-full rounded border border-gray-200 px-2 py-1 text-sm resize-none focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs text-gray-500">Canvas width (px)</label>
          <Input type="number" min={100} max={10000} value={width} onChange={(e) => setWidth(e.target.value)} />
        </div>

        <div className="space-y-1">
          <label className="text-xs text-gray-500">Canvas height (px)</label>
          <Input type="number" min={100} max={10000} value={height} onChange={(e) => setHeight(e.target.value)} />
        </div>

        {error && <p role="alert" className="text-xs text-red-600">{error}</p>}

        <Button type="submit" disabled={saving || !name.trim()}>
          {saving ? 'Saving…' : 'Save settings'}
        </Button>

        {isAdmin && (
          <div className="mt-auto pt-4 border-t">
            <Button
              type="button"
              variant="secondary"
              onClick={() => { setConfirmDelete(true); setDeleteError(null); }}
              className="w-full text-red-700 border-red-200 hover:bg-red-50"
            >
              Delete display
            </Button>
          </div>
        )}
      </form>

      {confirmDelete && (
        <ConfirmDialog
          title="Delete display?"
          message={`This will permanently delete "${displayName}" and all its elements. This cannot be undone.`}
          confirmLabel="Delete"
          onConfirm={handleDelete}
          onCancel={() => { setConfirmDelete(false); setDeleteError(null); }}
          pending={deleting}
          errorMessage={deleteError ?? undefined}
        />
      )}
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add src/app/displays/[slug]/canvas/DisplaySettingsPanel.tsx
git commit -m "feat: add DisplaySettingsPanel with name, canvas size, and delete"
```

---

## Task 11: Wire everything in `DiagramCanvas` and `useCanvasSave`

**Files:**
- Modify: `src/app/displays/[slug]/canvas/useCanvasSave.ts`
- Modify: `src/app/displays/[slug]/canvas/DiagramCanvas.tsx`

- [ ] **Step 1: Update `useCanvasSave`**

Replace `src/app/displays/[slug]/canvas/useCanvasSave.ts` with:

```ts
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Node, Edge } from '@xyflow/react';
import { nodeToDbElement, edgeToDbConnector } from '@/lib/canvas/flow-to-db';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

const BACKGROUND_NODE_ID = '__background__';
const DEBOUNCE_MS = 1000;

export function useCanvasSave(
  displayId: string,
  canvasWidth: number,
  canvasHeight: number,
) {
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const save = useCallback(
    async (nodes: Node[], edges: Edge[]) => {
      const elementNodes = nodes.filter((n) => n.id !== BACKGROUND_NODE_ID);
      const elements = elementNodes.map((n) => nodeToDbElement(n, canvasWidth, canvasHeight));
      const connectors = edges.map((e) => edgeToDbConnector(e));

      setSaveStatus('saving');
      try {
        const res = await fetch(`/api/displays/${displayId}/elements`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ elements, connectors }),
        });
        setSaveStatus(res.ok ? 'saved' : 'error');
      } catch {
        setSaveStatus('error');
      }
    },
    [displayId, canvasWidth, canvasHeight],
  );

  const scheduleSave = useCallback(
    (nodes: Node[], edges: Edge[]) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => save(nodes, edges), DEBOUNCE_MS);
    },
    [save],
  );

  useEffect(() => {
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, []);

  return { saveStatus, scheduleSave };
}
```

Key changes from the original:
- Parameters renamed `diagramWidth`/`diagramHeight` → `canvasWidth`/`canvasHeight`
- `shapeNodes` filter renamed to `elementNodes` (same logic — excludes `__background__`)
- `nodeToDbElement` cast removed — it now accepts `Node` (not `Node<ElementNodeData>`)

- [ ] **Step 2: Replace `DiagramCanvas`**

Replace `src/app/displays/[slug]/canvas/DiagramCanvas.tsx` with:

```tsx
'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  ConnectionMode,
  useNodesState,
  useEdgesState,
  addEdge,
  useReactFlow,
  type Node,
  type Edge,
  type Connection,
  type NodeMouseHandler,
  type EdgeMouseHandler,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { v4 as uuid } from 'uuid';
import { BackgroundNode, type BackgroundNodeData } from './nodes/BackgroundNode';
import { ShapeNode } from './nodes/ShapeNode';
import { ImageNode } from './nodes/ImageNode';
import { EditorToolbar, type ActiveTool } from './EditorToolbar';
import { PropertyPanel } from './PropertyPanel';
import { DisplaySettingsPanel } from './DisplaySettingsPanel';
import { useCanvasSave } from './useCanvasSave';
import { dbElementToNode, dbConnectorToEdge, type ElementNodeData } from '@/lib/canvas/db-to-flow';
import { SHAPE_TYPES, type ShapeType } from '@/lib/canvas/shape-paths';
import type { DisplayElement, DisplayConnector } from '@/lib/db/schema';
import { useRouter } from 'next/navigation';

const nodeTypes = { background: BackgroundNode, shape: ShapeNode, image: ImageNode };
const BACKGROUND_NODE_ID = '__background__';

interface DiagramCanvasProps {
  displayId: string;
  displayName: string;
  displayDescription: string;
  canvasWidth: number;
  canvasHeight: number;
  userRole: string;
  editMode: boolean;
  onToggleEdit: () => void;
}

function DiagramCanvasInner({
  displayId,
  displayName,
  displayDescription,
  canvasWidth,
  canvasHeight,
  userRole,
  editMode,
  onToggleEdit,
}: DiagramCanvasProps) {
  const isDesigner = userRole === 'designer' || userRole === 'admin';
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [activeTool, setActiveTool] = useState<ActiveTool>('select');
  const [selectedNode, setSelectedNode] = useState<Node<ElementNodeData> | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<Edge | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<'idle' | 'uploading' | 'error'>('idle');

  // Local copies of display metadata that can be updated via settings panel
  const [localName, setLocalName] = useState(displayName);
  const [localDesc, setLocalDesc] = useState(displayDescription);
  const [localCanvasWidth, setLocalCanvasWidth] = useState(canvasWidth);
  const [localCanvasHeight, setLocalCanvasHeight] = useState(canvasHeight);

  const router = useRouter();

  const drawingRef = useRef<{
    isDrawing: boolean;
    startX: number;
    startY: number;
    shapeType: ShapeType;
    ghostId: string;
  } | null>(null);
  const globalMouseUpRef = useRef<((e: MouseEvent) => void) | null>(null);

  const { screenToFlowPosition } = useReactFlow();
  const { saveStatus, scheduleSave } = useCanvasSave(displayId, localCanvasWidth, localCanvasHeight);
  const hasLoadedRef = useRef(false);

  // Load elements on mount
  useEffect(() => {
    const bgNode: Node<BackgroundNodeData> = {
      id: BACKGROUND_NODE_ID,
      type: 'background',
      position: { x: 0, y: 0 },
      data: { canvasWidth: localCanvasWidth, canvasHeight: localCanvasHeight },
      zIndex: 0,
      draggable: false,
      selectable: false,
      deletable: false,
    };
    fetch(`/api/displays/${displayId}/elements`)
      .then((r) => {
        if (!r.ok) throw new Error(`elements fetch failed: ${r.status}`);
        return r.json() as Promise<{ elements: DisplayElement[]; connectors: DisplayConnector[] }>;
      })
      .then(({ elements, connectors }) => {
        const elementNodes = elements.map((el) =>
          dbElementToNode(el, localCanvasWidth, localCanvasHeight, displayId),
        );
        setNodes([bgNode, ...elementNodes]);
        setEdges(connectors.map((c) => dbConnectorToEdge(c)));
        hasLoadedRef.current = true;
      })
      .catch((err) => {
        console.error('[DiagramCanvas] failed to load elements:', err);
        setNodes([bgNode]);
        hasLoadedRef.current = true;
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayId]);

  // Sync background node when canvas dimensions change (e.g. after settings save)
  useEffect(() => {
    setNodes((nds) =>
      nds.map((n) =>
        n.id === BACKGROUND_NODE_ID
          ? { ...n, data: { canvasWidth: localCanvasWidth, canvasHeight: localCanvasHeight } }
          : n,
      ),
    );
  }, [localCanvasWidth, localCanvasHeight, setNodes]);

  // Auto-save on nodes/edges change after initial load (debounced, edit mode only)
  useEffect(() => {
    if (!editMode || !hasLoadedRef.current) return;
    scheduleSave(nodes, edges);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, edges, editMode]);

  const onConnect = useCallback(
    (connection: Connection) => {
      setEdges((es) => addEdge({ ...connection, id: uuid() }, es));
    },
    [setEdges],
  );

  const onNodeClick: NodeMouseHandler = useCallback(
    (_e, node) => {
      if (node.id === BACKGROUND_NODE_ID) return;
      if (activeTool === 'delete') {
        setNodes((ns) => ns.filter((n) => n.id !== node.id));
        setEdges((es) => es.filter((e) => e.source !== node.id && e.target !== node.id));
        setSelectedNode(null);
      } else {
        setSelectedNode(node as Node<ElementNodeData>);
        setSelectedEdge(null);
      }
    },
    [activeTool, setNodes, setEdges],
  );

  const onEdgeClick: EdgeMouseHandler = useCallback(
    (_e, edge) => {
      if (activeTool === 'delete') {
        setEdges((es) => es.filter((e) => e.id !== edge.id));
        setSelectedEdge(null);
      } else {
        setSelectedEdge(edge);
        setSelectedNode(null);
      }
    },
    [activeTool, setEdges],
  );

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key !== 'Backspace' && e.key !== 'Delete') return;
      if (selectedNode) {
        setNodes((ns) => ns.filter((n) => n.id !== selectedNode.id));
        setEdges((es) => es.filter((e) => e.source !== selectedNode.id && e.target !== selectedNode.id));
        setSelectedNode(null);
      }
      if (selectedEdge) {
        setEdges((es) => es.filter((e) => e.id !== selectedEdge.id));
        setSelectedEdge(null);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedNode, selectedEdge, setNodes, setEdges]);

  const onPaneMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (!editMode || !SHAPE_TYPES.includes(activeTool as ShapeType)) return;
      const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      const ghostId = uuid();
      drawingRef.current = { isDrawing: true, startX: pos.x, startY: pos.y, shapeType: activeTool as ShapeType, ghostId };
      const cleanup = () => {
        if (drawingRef.current?.ghostId === ghostId) {
          setNodes((ns) => ns.filter((n) => n.id !== ghostId));
          drawingRef.current = null;
        }
        window.removeEventListener('mouseup', cleanup);
        globalMouseUpRef.current = null;
      };
      globalMouseUpRef.current = cleanup;
      window.addEventListener('mouseup', cleanup, { once: true });
      setNodes((ns) => [...ns, {
        id: ghostId, type: 'shape',
        position: { x: pos.x, y: pos.y },
        data: { label: null, style: { fill: '#dbeafe', stroke: '#3B82F6', opacity: 0.7 }, shapeType: activeTool as ShapeType },
        zIndex: 99, style: { width: 0, height: 0 }, draggable: false, selectable: false,
      }]);
    },
    [editMode, activeTool, screenToFlowPosition, setNodes],
  );

  const onPaneMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (!drawingRef.current?.isDrawing) return;
      const { startX, startY, ghostId } = drawingRef.current;
      const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      const x = Math.min(startX, pos.x);
      const y = Math.min(startY, pos.y);
      const w = Math.abs(pos.x - startX);
      const h = Math.abs(pos.y - startY);
      setNodes((ns) => ns.map((n) =>
        n.id === ghostId ? { ...n, position: { x, y }, style: { ...n.style, width: w, height: h } } : n,
      ));
    },
    [screenToFlowPosition, setNodes],
  );

  const onPaneMouseUp = useCallback(
    (e: React.MouseEvent) => {
      if (!drawingRef.current?.isDrawing) return;
      const { startX, startY, shapeType, ghostId } = drawingRef.current;
      drawingRef.current = null;
      if (globalMouseUpRef.current) {
        window.removeEventListener('mouseup', globalMouseUpRef.current);
        globalMouseUpRef.current = null;
      }
      const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      const x = Math.min(startX, pos.x);
      const y = Math.min(startY, pos.y);
      const w = Math.abs(pos.x - startX);
      const h = Math.abs(pos.y - startY);
      if (w < 10 || h < 10) { setNodes((ns) => ns.filter((n) => n.id !== ghostId)); return; }
      const finalId = uuid();
      const newNode: Node<ElementNodeData> = {
        id: finalId, type: 'shape',
        position: { x, y },
        data: { label: null, style: { fill: 'transparent', stroke: '#374151', strokeWidth: 1.5, opacity: 1, fontSize: 12 }, shapeType },
        zIndex: 1,
        style: { width: w, height: h },
      };
      setNodes((ns) => ns.filter((n) => n.id !== ghostId).concat(newNode));
      setSelectedNode(newNode);
      setActiveTool('select');
    },
    [screenToFlowPosition, setNodes],
  );

  async function handleImagePicked(file: File) {
    setUploadStatus('uploading');
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch(`/api/displays/${displayId}/uploads`, { method: 'POST', body: form });
      if (!res.ok) { setUploadStatus('error'); return; }
      const { uploadId, format, width: nativeW, height: nativeH } = await res.json() as {
        uploadId: string; format: string; width: number | null; height: number | null;
      };

      // Center image on canvas, scale down proportionally if larger than canvas
      const nW = nativeW ?? 800;
      const nH = nativeH ?? 600;
      const scale = Math.min(1, localCanvasWidth / nW, localCanvasHeight / nH);
      const scaledW = Math.round(nW * scale);
      const scaledH = Math.round(nH * scale);
      const x = (localCanvasWidth - scaledW) / 2;
      const y = (localCanvasHeight - scaledH) / 2;

      setNodes((ns) => [...ns, {
        id: uuid(), type: 'image',
        position: { x, y },
        data: { uploadId, format, displayId },
        zIndex: 1,
        style: { width: scaledW, height: scaledH },
      }]);
      setUploadStatus('idle');
    } catch {
      setUploadStatus('error');
    }
  }

  const canvasStyle: React.CSSProperties =
    editMode && SHAPE_TYPES.includes(activeTool as ShapeType)
      ? { cursor: 'crosshair' }
      : activeTool === 'delete'
      ? { cursor: 'not-allowed' }
      : {};

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b bg-white px-3 py-2">
        <span className="font-medium text-sm">{localName}</span>
        <div className="ml-auto flex items-center gap-2">
          {isDesigner && (
            <button
              onClick={() => setSettingsOpen((o) => !o)}
              className={`rounded px-2 py-1 text-xs font-medium transition-colors ${
                settingsOpen ? 'bg-gray-200 text-gray-900' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              ⚙ Settings
            </button>
          )}
          {isDesigner && (
            <button
              onClick={onToggleEdit}
              className={`rounded px-2 py-1 text-xs font-medium transition-colors ${
                editMode ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              {editMode ? 'Editing' : 'Edit'}
            </button>
          )}
        </div>
      </div>

      <div
        className="relative flex-1"
        style={canvasStyle}
        onMouseDown={onPaneMouseDown}
        onMouseMove={onPaneMouseMove}
        onMouseUp={onPaneMouseUp}
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onNodeClick={onNodeClick}
          onEdgeClick={onEdgeClick}
          onPaneClick={() => { setSelectedNode(null); setSelectedEdge(null); }}
          nodeTypes={nodeTypes}
          connectionMode={ConnectionMode.Loose}
          nodesDraggable={editMode && activeTool === 'select'}
          nodesConnectable={editMode && activeTool === 'connector'}
          elementsSelectable={editMode}
          panOnDrag={activeTool === 'select' || !editMode}
          fitView
          fitViewOptions={{ padding: 0.05 }}
          minZoom={0.05}
          maxZoom={20}
        >
          <Background />
        </ReactFlow>

        {editMode && isDesigner && (
          /* eslint-disable-next-line jsx-a11y/no-static-element-interactions */
          <div
            onMouseDown={(e) => e.stopPropagation()}
            onMouseMove={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
          >
            <EditorToolbar
              activeTool={activeTool}
              onToolChange={setActiveTool}
              saveStatus={saveStatus}
              uploadStatus={uploadStatus}
              onImagePicked={handleImagePicked}
            />
            {!settingsOpen && (
              <PropertyPanel selectedNode={selectedNode} selectedEdge={selectedEdge} />
            )}
          </div>
        )}

        {settingsOpen && isDesigner && (
          <DisplaySettingsPanel
            displayId={displayId}
            displayName={localName}
            description={localDesc}
            canvasWidth={localCanvasWidth}
            canvasHeight={localCanvasHeight}
            userRole={userRole}
            onClose={() => setSettingsOpen(false)}
            onSaved={({ name, description, canvasWidth, canvasHeight }) => {
              setLocalName(name);
              setLocalDesc(description);
              setLocalCanvasWidth(canvasWidth);
              setLocalCanvasHeight(canvasHeight);
              setSettingsOpen(false);
            }}
            onDeleted={() => router.push('/displays')}
          />
        )}
      </div>
    </div>
  );
}

export function DiagramCanvas(props: DiagramCanvasProps) {
  return (
    <ReactFlowProvider>
      <DiagramCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
```

- [ ] **Step 3: Commit**

```bash
git add src/app/displays/[slug]/canvas/DiagramCanvas.tsx \
  src/app/displays/[slug]/canvas/useCanvasSave.ts
git commit -m "feat: wire ImageNode, DisplaySettingsPanel, and Image tool into DiagramCanvas"
```

---

## Task 12: Simplify `DisplayViewer`

**Files:**
- Modify: `src/app/displays/[slug]/DisplayViewer.tsx`

- [ ] **Step 1: Replace the full file**

```tsx
'use client';
import { useEffect, useState } from 'react';
import { DiagramCanvas } from './canvas/DiagramCanvas';

interface DisplayData {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  diagramWidth: number | null;
  diagramHeight: number | null;
  status: string;
}

interface Props {
  slug: string;
  userRole: string;
}

export default function DisplayViewer({ slug, userRole }: Props) {
  const [display, setDisplay] = useState<DisplayData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);

  useEffect(() => {
    fetch(`/api/displays/${slug}`)
      .then(async (res) => {
        if (res.status === 404) { setError('Display not found'); return; }
        if (!res.ok) { setError('Failed to load display'); return; }
        setDisplay(await res.json());
      })
      .catch(() => setError('Network error'));
  }, [slug]);

  if (error) {
    return <div className="flex h-full items-center justify-center text-red-600 text-sm">{error}</div>;
  }

  if (!display) {
    return <div className="flex h-full items-center justify-center text-gray-400 text-sm">Loading…</div>;
  }

  return (
    <DiagramCanvas
      displayId={display.id}
      displayName={display.name}
      displayDescription={display.description ?? ''}
      canvasWidth={display.diagramWidth ?? 1920}
      canvasHeight={display.diagramHeight ?? 1080}
      userRole={userRole}
      editMode={editMode}
      onToggleEdit={() => setEditMode((e) => !e)}
    />
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add src/app/displays/[slug]/DisplayViewer.tsx
git commit -m "refactor: simplify DisplayViewer — remove SVG fetch and UploadArea"
```

---

## Task 13: Full test run and smoke-test

- [ ] **Step 1: Run all tests**

```bash
npx vitest run
```

Expected: all tests pass. Fix any failures before continuing.

- [ ] **Step 2: Apply migration to dev DB (if running locally)**

```bash
npx drizzle-kit migrate
```

- [ ] **Step 3: Start dev server**

```bash
npm run dev
```

- [ ] **Step 4: Smoke-test the golden path**

Open `http://localhost:3000` and verify:

1. Create a new display — canvas opens blank white (1920×1080) with no upload prompt
2. Click **Edit** → EditorToolbar appears on the left
3. Press `I` or click the Image (▣) button → file picker opens
4. Select a PNG or SVG → image appears centered on canvas, toolbar returns to Select
5. Click the image → Property panel on the right shows "Image" title with only Z-index controls (no fill/stroke)
6. Drag image to a new position → position persists after a 1-second save
7. Resize image via handles → size persists
8. Press Backspace with image selected → image removed from canvas
9. Click **⚙ Settings** → settings panel slides in from the right (property panel hides)
10. Change canvas width to `2560`, click Save settings → background node expands
11. As admin: settings panel shows Delete display button; clicking it opens confirmation dialog, confirming deletes and redirects to `/displays`

- [ ] **Step 5: Fix any issues found in smoke-test and commit**

```bash
git add -p
git commit -m "fix: resolve issues found during smoke test"
```
