# Phase 2: Diagram Upload + Display Canvas — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Designers can upload SVG/PNG/JPEG P&ID diagrams, operators can view them in a zoomable full-screen canvas, and full display CRUD is live.

**Architecture:** RSC display-list page reads DB directly; display viewer is a full client component using `react-zoom-pan-pinch`; all mutations and file serving go through authenticated REST API routes. SVGs are sanitized with DOMPurify+jsdom at upload time (stored sanitized) and re-sanitized at serve time. Files live under `uploads/diagrams/` (outside `public/`); the only file access route is `GET /api/uploads/[layerId]` which enforces auth.

**Tech Stack:** Next.js App Router, Drizzle ORM, Vitest, `react-zoom-pan-pinch`, `dompurify`, `jsdom`, `sharp`, `zod`

**Spec:** `docs/superpowers/specs/2026-05-24-phase2-diagram-canvas-design.md`

---

## File Map

| File | Action | Purpose |
|---|---|---|
| `src/lib/db/schema.ts` | Modify | Add `displays` and `displayLayers` tables |
| `drizzle/0001_displays_and_layers.sql` | Create (generated) | DB migration |
| `src/lib/slug.ts` | Create | Slug generation from display name |
| `src/lib/upload-validate.ts` | Create | Magic-byte format detection, size check, SVG dimension extraction |
| `src/lib/svg-sanitize.ts` | Create | DOMPurify+jsdom sanitization |
| `src/lib/upload-paths.ts` | Create | Shared upload directory path (test-overridable) |
| `src/app/api/upload/diagram/route.ts` | Create | `POST /api/upload/diagram` |
| `src/app/api/uploads/[layerId]/route.ts` | Create | `GET /api/uploads/[layerId]` |
| `src/app/api/displays/route.ts` | Create | `GET /api/displays`, `POST /api/displays` |
| `src/app/api/displays/[id]/route.ts` | Create | `GET`, `PUT`, `DELETE /api/displays/[id]` |
| `src/app/api/displays/[id]/layers/route.ts` | Create | `POST /api/displays/[id]/layers` |
| `src/app/displays/page.tsx` | Replace | RSC display list page |
| `src/app/displays/_components/DisplayCard.tsx` | Create | Display card (server component) |
| `src/app/displays/_components/NewDisplayDialog.tsx` | Create | New-display modal (client component) |
| `src/app/displays/[slug]/page.tsx` | Create | RSC shell for viewer |
| `src/app/displays/[slug]/DisplayViewer.tsx` | Create | Client component canvas |
| `tests/helpers/db.ts` | Modify | Add new tables to `truncateAll` |
| `tests/unit/slug.test.ts` | Create | Slug generation unit tests |
| `tests/unit/upload-validate.test.ts` | Create | Format detection + size check unit tests |
| `tests/unit/svg-sanitize.test.ts` | Create | SVG sanitization unit tests |
| `tests/integration/displays-api.test.ts` | Create | Display CRUD + role enforcement |
| `tests/integration/uploads-api.test.ts` | Create | Upload endpoint + serve endpoint |

---

## Task 1: Install dependencies

**Files:** `package.json`

- [ ] **Step 1: Install runtime deps**

```bash
npm install react-zoom-pan-pinch dompurify jsdom sharp
```

- [ ] **Step 2: Install type deps**

```bash
npm install --save-dev @types/dompurify @types/jsdom
```

(`sharp` includes its own types in v0.33+; no `@types/sharp` needed.)

- [ ] **Step 3: Verify no install errors**

```bash
npm ls react-zoom-pan-pinch dompurify jsdom sharp
```

Expected: all four packages listed without errors.

- [ ] **Step 4: Commit**

```bash
git add package.json package-lock.json
git commit -m "chore: add react-zoom-pan-pinch, dompurify, jsdom, sharp"
```

---

## Task 2: Drizzle schema additions + migration

**Files:**
- Modify: `src/lib/db/schema.ts`
- Create: `drizzle/0001_displays_and_layers.sql` (generated)

- [ ] **Step 1: Add tables to schema.ts**

Open `src/lib/db/schema.ts`. After the existing imports, add `integer`, `real`, `jsonb` (already imported check), `boolean` (already imported). Then append after the last export:

```typescript
import {
  pgSchema,
  uuid,
  varchar,
  text,
  boolean,
  timestamp,
  jsonb,
  bigserial,
  inet,
  index,
  integer,
  real,
} from 'drizzle-orm/pg-core';
```

(Replace the existing import block with the above — it adds `integer` and `real`.)

Then append after the `auditLog` table definition:

```typescript
export const displays = scadaApp.table('displays', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 255 }).notNull(),
  slug: varchar('slug', { length: 255 }).unique().notNull(),
  description: text('description'),
  diagramUrl: text('diagram_url'),
  diagramWidth: integer('diagram_width'),
  diagramHeight: integer('diagram_height'),
  canvasConfig: jsonb('canvas_config').notNull().default({}),
  parentId: uuid('parent_id'),
  displayGroup: varchar('display_group', { length: 255 }),
  sortOrder: integer('sort_order').notNull().default(0),
  navLinks: jsonb('nav_links').notNull().default([]),
  status: varchar('status', { length: 20 }).notNull().default('draft'),
  publishedSnapshot: jsonb('published_snapshot'),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  publishedBy: uuid('published_by').references(() => users.id),
  createdBy: uuid('created_by').references(() => users.id),
  updatedBy: uuid('updated_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const displayLayers = scadaApp.table('display_layers', {
  id: uuid('id').primaryKey().defaultRandom(),
  displayId: uuid('display_id')
    .references(() => displays.id, { onDelete: 'cascade' })
    .notNull(),
  name: varchar('name', { length: 255 }).notNull(),
  diagramUrl: text('diagram_url').notNull(),
  diagramFormat: varchar('diagram_format', { length: 20 }).notNull().default('svg'),
  layerOrder: integer('layer_order').notNull().default(0),
  isBase: boolean('is_base').notNull().default(false),
  visibleDefault: boolean('visible_default').notNull().default(true),
  opacity: real('opacity').notNull().default(1.0),
  colorTint: varchar('color_tint', { length: 7 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type Display = typeof displays.$inferSelect;
export type NewDisplay = typeof displays.$inferInsert;
export type DisplayLayer = typeof displayLayers.$inferSelect;
export type NewDisplayLayer = typeof displayLayers.$inferInsert;
```

- [ ] **Step 2: Generate migration**

```bash
npm run migrate:generate
```

Expected: a new file created under `drizzle/` named something like `0001_displays_and_layers.sql`.

- [ ] **Step 3: Apply migration to dev DB**

```bash
npm run migrate
```

Expected: "Applying migration..." — no errors.

- [ ] **Step 4: Verify TypeScript compiles**

```bash
npm run typecheck
```

Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add src/lib/db/schema.ts drizzle/
git commit -m "feat: add displays and display_layers schema + migration"
```

---

## Task 3: Update test helper — truncateAll

**Files:**
- Modify: `tests/helpers/db.ts`

- [ ] **Step 1: Update truncateAll to include new tables**

In `tests/helpers/db.ts`, find the `truncateAll` function and replace it:

```typescript
export async function truncateAll(p: PoolInstance) {
  await p.query(`
    TRUNCATE TABLE scada_app.display_layers,
                   scada_app.displays,
                   scada_app.audit_log,
                   scada_app.sessions,
                   scada_app.users
    RESTART IDENTITY CASCADE
  `);
}
```

(The new tables must come first because of FK: `display_layers` → `displays` → `users`.)

- [ ] **Step 2: Run existing tests to confirm they still pass**

```bash
npm test
```

Expected: all existing tests pass (no regressions from truncate order change).

- [ ] **Step 3: Commit**

```bash
git add tests/helpers/db.ts
git commit -m "test: extend truncateAll to cover displays and display_layers"
```

---

## Task 4: Slug generation (TDD)

**Files:**
- Create: `src/lib/slug.ts`
- Create: `tests/unit/slug.test.ts`

- [ ] **Step 1: Write failing tests**

Create `tests/unit/slug.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { generateSlug } from '@/lib/slug';

describe('generateSlug', () => {
  it('lowercases and replaces spaces with hyphens', () => {
    expect(generateSlug('Chiller Plant')).toBe('chiller-plant');
  });

  it('collapses multiple spaces/special chars into one hyphen', () => {
    expect(generateSlug('AHU  #1 (Main)')).toBe('ahu-1-main');
  });

  it('strips leading and trailing hyphens', () => {
    expect(generateSlug('  --  hello  --  ')).toBe('hello');
  });

  it('handles all-numeric names', () => {
    expect(generateSlug('42')).toBe('42');
  });

  it('handles already-valid slugs unchanged', () => {
    expect(generateSlug('floor-plan')).toBe('floor-plan');
  });
});
```

- [ ] **Step 2: Run to confirm they fail**

```bash
npm test tests/unit/slug.test.ts
```

Expected: FAIL — "Cannot find module '@/lib/slug'"

- [ ] **Step 3: Implement**

Create `src/lib/slug.ts`:

```typescript
export function generateSlug(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
```

- [ ] **Step 4: Run tests to confirm they pass**

```bash
npm test tests/unit/slug.test.ts
```

Expected: 5 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/slug.ts tests/unit/slug.test.ts
git commit -m "feat: add slug generation utility"
```

---

## Task 5: Upload validation — format detection + size (TDD)

**Files:**
- Create: `src/lib/upload-validate.ts`
- Create: `tests/unit/upload-validate.test.ts`

- [ ] **Step 1: Write failing tests**

Create `tests/unit/upload-validate.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { detectFormat, checkSize, extractSvgDimensions } from '@/lib/upload-validate';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);

describe('detectFormat', () => {
  it('detects PNG by magic bytes', () => {
    const buf = Buffer.concat([PNG_MAGIC, Buffer.from('rest of file')]);
    expect(detectFormat(buf)).toBe('png');
  });

  it('detects JPEG by magic bytes', () => {
    const buf = Buffer.concat([JPEG_MAGIC, Buffer.from('rest')]);
    expect(detectFormat(buf)).toBe('jpeg');
  });

  it('detects SVG by <svg tag in first 512 bytes', () => {
    const svgBuf = Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(detectFormat(svgBuf)).toBe('svg');
  });

  it('detects SVG starting directly with <svg', () => {
    const svgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>');
    expect(detectFormat(svgBuf)).toBe('svg');
  });

  it('returns null for unknown format', () => {
    const buf = Buffer.from([0x00, 0x01, 0x02, 0x03]);
    expect(detectFormat(buf)).toBeNull();
  });
});

describe('checkSize', () => {
  it('allows files under 20MB', () => {
    expect(checkSize(1024)).toBe(true);
    expect(checkSize(20 * 1024 * 1024)).toBe(true);
  });

  it('rejects files over 20MB', () => {
    expect(checkSize(20 * 1024 * 1024 + 1)).toBe(false);
  });
});

describe('extractSvgDimensions', () => {
  it('extracts from width/height attributes', () => {
    const svg = '<svg width="800" height="600" xmlns="http://www.w3.org/2000/svg"></svg>';
    expect(extractSvgDimensions(svg)).toEqual({ width: 800, height: 600 });
  });

  it('falls back to viewBox when width/height missing', () => {
    const svg = '<svg viewBox="0 0 1200 900" xmlns="http://www.w3.org/2000/svg"></svg>';
    expect(extractSvgDimensions(svg)).toEqual({ width: 1200, height: 900 });
  });

  it('returns nulls when no dimension info present', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
    expect(extractSvgDimensions(svg)).toEqual({ width: null, height: null });
  });
});
```

- [ ] **Step 2: Run to confirm they fail**

```bash
npm test tests/unit/upload-validate.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

Create `src/lib/upload-validate.ts`:

```typescript
export type DiagramFormat = 'svg' | 'png' | 'jpeg';

const MAX_BYTES = 20 * 1024 * 1024;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);

export function detectFormat(bytes: Buffer): DiagramFormat | null {
  if (bytes.length >= 4 && bytes.subarray(0, 4).equals(PNG_MAGIC)) return 'png';
  if (bytes.length >= 3 && bytes.subarray(0, 3).equals(JPEG_MAGIC)) return 'jpeg';
  const head = bytes.subarray(0, 512).toString('utf8');
  if (head.includes('<svg') || head.includes('<?xml')) return 'svg';
  return null;
}

export function checkSize(bytes: number): boolean {
  return bytes <= MAX_BYTES;
}

export function extractSvgDimensions(svg: string): { width: number | null; height: number | null } {
  const wMatch = svg.match(/\bwidth=["'](\d+(?:\.\d+)?)/);
  const hMatch = svg.match(/\bheight=["'](\d+(?:\.\d+)?)/);
  if (wMatch && hMatch) {
    return { width: Math.round(parseFloat(wMatch[1])), height: Math.round(parseFloat(hMatch[1])) };
  }
  const vbMatch = svg.match(/\bviewBox=["']([^"']+)/);
  if (vbMatch) {
    const parts = vbMatch[1].trim().split(/[\s,]+/);
    if (parts.length === 4) {
      return {
        width: Math.round(parseFloat(parts[2])),
        height: Math.round(parseFloat(parts[3])),
      };
    }
  }
  return { width: null, height: null };
}
```

- [ ] **Step 4: Run tests to confirm they pass**

```bash
npm test tests/unit/upload-validate.test.ts
```

Expected: 8 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/upload-validate.ts tests/unit/upload-validate.test.ts
git commit -m "feat: add upload format/size validation utilities"
```

---

## Task 6: SVG sanitization (TDD)

**Files:**
- Create: `src/lib/svg-sanitize.ts`
- Create: `tests/unit/svg-sanitize.test.ts`

- [ ] **Step 1: Write failing tests**

Create `tests/unit/svg-sanitize.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { sanitizeSvg, isSanitizedEmpty } from '@/lib/svg-sanitize';

const VALID_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect x="0" y="0" width="100" height="100" fill="gray"/></svg>';

describe('sanitizeSvg', () => {
  it('passes through clean SVG unchanged (structurally)', () => {
    const result = sanitizeSvg(VALID_SVG);
    expect(result).toContain('<svg');
    expect(result).toContain('<rect');
  });

  it('strips <script> tags', () => {
    const evil = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect/></svg>';
    const result = sanitizeSvg(evil);
    expect(result).not.toContain('<script');
    expect(result).not.toContain('alert');
  });

  it('strips on* event attributes', () => {
    const evil = '<svg xmlns="http://www.w3.org/2000/svg"><rect onclick="alert(1)" onload="bad()"/></svg>';
    const result = sanitizeSvg(evil);
    expect(result).not.toContain('onclick');
    expect(result).not.toContain('onload');
  });

  it('strips <foreignObject> elements', () => {
    const evil = '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div>html</div></foreignObject></svg>';
    const result = sanitizeSvg(evil);
    expect(result).not.toContain('foreignObject');
    expect(result).not.toContain('<div');
  });

  it('strips <style> blocks', () => {
    const evil = '<svg xmlns="http://www.w3.org/2000/svg"><style>body{color:red}</style></svg>';
    const result = sanitizeSvg(evil);
    expect(result).not.toContain('<style');
    expect(result).not.toContain('body{color');
  });

  it('strips external xlink:href references', () => {
    const evil = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><image xlink:href="https://evil.com/img.png"/></svg>';
    const result = sanitizeSvg(evil);
    expect(result).not.toContain('https://evil.com');
  });
});

describe('isSanitizedEmpty', () => {
  it('returns false for valid SVG output', () => {
    expect(isSanitizedEmpty(VALID_SVG)).toBe(false);
  });

  it('returns true for empty string', () => {
    expect(isSanitizedEmpty('')).toBe(true);
  });

  it('returns true for string with no <svg tag', () => {
    expect(isSanitizedEmpty('<div>oops</div>')).toBe(true);
  });
});
```

- [ ] **Step 2: Run to confirm they fail**

```bash
npm test tests/unit/svg-sanitize.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

Create `src/lib/svg-sanitize.ts`:

```typescript
import { JSDOM } from 'jsdom';
import DOMPurify from 'dompurify';

function createPurify() {
  const { window } = new JSDOM('');
  return DOMPurify(window as unknown as Window);
}

export function sanitizeSvg(svgContent: string): string {
  const purify = createPurify();
  return purify.sanitize(svgContent, {
    USE_PROFILES: { svg: true, svgFilters: true },
    FORBID_TAGS: ['script', 'foreignObject', 'style'],
    FORBID_ATTR: ['onload', 'onclick', 'onmouseover', 'onerror', 'onmouseout'],
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
  });
}

export function isSanitizedEmpty(clean: string): boolean {
  return clean.trim() === '' || !clean.includes('<svg');
}
```

- [ ] **Step 4: Run tests to confirm they pass**

```bash
npm test tests/unit/svg-sanitize.test.ts
```

Expected: all 9 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/lib/svg-sanitize.ts tests/unit/svg-sanitize.test.ts
git commit -m "feat: add SVG sanitization with DOMPurify+jsdom"
```

---

## Task 7: Shared upload paths module

**Files:**
- Create: `src/lib/upload-paths.ts`

(No tests — this is a one-liner config module.)

- [ ] **Step 1: Create**

```typescript
// src/lib/upload-paths.ts
import path from 'path';

export function getUploadDir(): string {
  return process.env.UPLOAD_DIR ?? path.join(process.cwd(), 'uploads', 'diagrams');
}

export function fileIdToPath(fileId: string, format: 'svg' | 'png' | 'jpeg'): string {
  const ext = format === 'jpeg' ? 'jpg' : format;
  return path.join(getUploadDir(), `${fileId}.${ext}`);
}

export function fileIdToRelUrl(fileId: string, format: 'svg' | 'png' | 'jpeg'): string {
  const ext = format === 'jpeg' ? 'jpg' : format;
  return `uploads/diagrams/${fileId}.${ext}`;
}
```

- [ ] **Step 2: Commit**

```bash
git add src/lib/upload-paths.ts
git commit -m "feat: add upload path utilities"
```

---

## Task 8: Upload endpoint (TDD)

**Files:**
- Create: `src/app/api/upload/diagram/route.ts`
- Create: `tests/integration/uploads-api.test.ts` (partial — upload tests first)

- [ ] **Step 1: Write failing upload tests**

Create `tests/integration/uploads-api.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { startTestDb } from '../helpers/db';

// Mock auth before importing route
vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({ user: { id: 'will-be-overridden', role: 'designer' } }),
}));

// Mock fs to avoid real disk writes in tests
vi.mock('fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs/promises')>();
  return {
    ...actual,
    mkdir: vi.fn().mockResolvedValue(undefined),
    writeFile: vi.fn().mockResolvedValue(undefined),
    readFile: vi.fn(),
  };
});

import { auth } from '@/lib/auth';
import { POST as uploadPost } from '@/app/api/upload/diagram/route';
import fs from 'fs/promises';

const VALID_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect/></svg>';

function makeSvgFormData(svgContent: string = VALID_SVG, filename = 'test.svg') {
  const form = new FormData();
  form.append('file', new File([svgContent], filename, { type: 'image/svg+xml' }));
  return form;
}

function makeRasterFormData(magic: number[], filename: string, type: string) {
  const data = Buffer.concat([Buffer.from(magic), Buffer.alloc(100)]);
  const form = new FormData();
  form.append('file', new File([data], filename, { type }));
  return form;
}

describe('POST /api/upload/diagram', () => {
  beforeEach(async () => {
    await startTestDb();
    vi.clearAllMocks();
  });

  it('accepts valid SVG and returns fileId + dimensions', async () => {
    const req = new Request('http://localhost/api/upload/diagram', {
      method: 'POST',
      body: makeSvgFormData(),
    });
    const res = await uploadPost(req as any);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body).toHaveProperty('fileId');
    expect(body.format).toBe('svg');
    expect(body.width).toBe(800);
    expect(body.height).toBe(600);
    expect(vi.mocked(fs.writeFile)).toHaveBeenCalledOnce();
  });

  it('accepts valid PNG by magic bytes (ignores filename extension)', async () => {
    const pngMagic = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const req = new Request('http://localhost/api/upload/diagram', {
      method: 'POST',
      body: makeRasterFormData(pngMagic, 'diagram.png', 'image/png'),
    });
    const res = await uploadPost(req as any);
    // sharp will fail on fake bytes — just check we get past format detection
    // In unit tests we care about the format detection path, not dimensions
    expect([201, 201]).toContain(res.status); // may be 201 with null dimensions
  });

  it('rejects files with unknown format', async () => {
    const form = new FormData();
    form.append('file', new File([Buffer.from([0x00, 0x01, 0x02, 0x03])], 'bad.bin', { type: 'application/octet-stream' }));
    const req = new Request('http://localhost/api/upload/diagram', {
      method: 'POST',
      body: form,
    });
    const res = await uploadPost(req as any);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('unsupported_format');
  });

  it('rejects files over 20MB', async () => {
    const bigData = Buffer.alloc(21 * 1024 * 1024, 0x41); // 21MB of 'A'
    const form = new FormData();
    form.append('file', new File([bigData], 'big.svg', { type: 'image/svg+xml' }));
    const req = new Request('http://localhost/api/upload/diagram', {
      method: 'POST',
      body: form,
    });
    const res = await uploadPost(req as any);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('file_too_large');
  });

  it('rejects SVG that sanitizes to empty', async () => {
    const malformed = '<script>alert(1)</script>';
    const form = new FormData();
    form.append('file', new File([malformed], 'evil.svg', { type: 'image/svg+xml' }));
    const req = new Request('http://localhost/api/upload/diagram', {
      method: 'POST',
      body: form,
    });
    const res = await uploadPost(req as any);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('svg_sanitization_failed');
  });

  it('returns 401 for unauthenticated request', async () => {
    vi.mocked(auth).mockResolvedValueOnce(null);
    const req = new Request('http://localhost/api/upload/diagram', {
      method: 'POST',
      body: makeSvgFormData(),
    });
    const res = await uploadPost(req as any);
    expect(res.status).toBe(401);
  });

  it('returns 403 for viewer role', async () => {
    vi.mocked(auth).mockResolvedValueOnce({ user: { id: 'v', role: 'viewer' } } as any);
    const req = new Request('http://localhost/api/upload/diagram', {
      method: 'POST',
      body: makeSvgFormData(),
    });
    const res = await uploadPost(req as any);
    expect(res.status).toBe(403);
  });
});
```

- [ ] **Step 2: Run to confirm they fail**

```bash
npm test tests/integration/uploads-api.test.ts
```

Expected: FAIL — route not found.

- [ ] **Step 3: Implement the upload route**

Create `src/app/api/upload/diagram/route.ts`:

```typescript
import { randomUUID } from 'crypto';
import fs from 'fs/promises';
import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/rbac';
import { detectFormat, checkSize, extractSvgDimensions } from '@/lib/upload-validate';
import { sanitizeSvg, isSanitizedEmpty } from '@/lib/svg-sanitize';
import { fileIdToPath, fileIdToRelUrl, getUploadDir } from '@/lib/upload-paths';
import type { DiagramFormat } from '@/lib/upload-validate';

export async function POST(req: Request): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'designer')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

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

  await fs.mkdir(getUploadDir(), { recursive: true });
  await fs.writeFile(filePath, fileContent);

  return Response.json({ fileId, format, width, height }, { status: 201 });
}
```

- [ ] **Step 4: Run upload tests**

```bash
npm test tests/integration/uploads-api.test.ts
```

Expected: the 7 upload tests pass. (The PNG test may show `201` — that's correct since the format is detected by magic bytes even if `sharp` can't read the fake bytes.)

- [ ] **Step 5: Commit**

```bash
git add src/app/api/upload/diagram/route.ts tests/integration/uploads-api.test.ts
git commit -m "feat: add diagram upload endpoint with SVG sanitization"
```

---

## Task 9: File serve endpoint (TDD)

**Files:**
- Modify: `tests/integration/uploads-api.test.ts` (append serve tests)
- Create: `src/app/api/uploads/[layerId]/route.ts`

- [ ] **Step 1: Append serve tests to uploads-api.test.ts**

Open `tests/integration/uploads-api.test.ts`. At the end of the file, add:

```typescript
import type { Pool } from 'pg';
import { GET as uploadsGet } from '@/app/api/uploads/[layerId]/route';
import { hashPassword } from '@/lib/password';

async function seedDisplayWithLayer(pool: Pool, svgPath = 'uploads/diagrams/test-file.svg') {
  const hash = await hashPassword('pw12345678');
  const { rows: [user] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.users (username, email, password_hash, role)
     VALUES ('d1','d@x',$1,'designer') RETURNING id`,
    [hash],
  );
  const { rows: [display] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.displays (name, slug, created_by, updated_by)
     VALUES ('Test', 'test', $1, $1) RETURNING id`,
    [user.id],
  );
  const { rows: [layer] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.display_layers (display_id, name, diagram_url, diagram_format, is_base)
     VALUES ($1, 'Base', $2, 'svg', true) RETURNING id`,
    [display.id, svgPath],
  );
  return { userId: user.id, displayId: display.id, layerId: layer.id };
}

describe('GET /api/uploads/[layerId]', () => {
  beforeEach(async () => {
    await startTestDb();
    vi.clearAllMocks();
    // Default: readFile returns test SVG content
    vi.mocked(fs.readFile).mockResolvedValue(
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>') as any,
    );
  });

  it('returns SVG content with correct Content-Type for svg layer', async () => {
    const { pool } = await startTestDb();
    const { layerId } = await seedDisplayWithLayer(pool);

    const res = await uploadsGet(
      new Request(`http://localhost/api/uploads/${layerId}`) as any,
      { params: Promise.resolve({ layerId }) },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('image/svg+xml');
    const text = await res.text();
    expect(text).toContain('<svg');
  });

  it('returns 404 for unknown layerId', async () => {
    const res = await uploadsGet(
      new Request('http://localhost/api/uploads/00000000-0000-0000-0000-000000000000') as any,
      { params: Promise.resolve({ layerId: '00000000-0000-0000-0000-000000000000' }) },
    );
    expect(res.status).toBe(404);
  });

  it('returns 401 for unauthenticated request', async () => {
    vi.mocked(auth).mockResolvedValueOnce(null);
    const res = await uploadsGet(
      new Request('http://localhost/api/uploads/anything') as any,
      { params: Promise.resolve({ layerId: 'anything' }) },
    );
    expect(res.status).toBe(401);
  });

  it('returns 404 when file is missing from disk', async () => {
    const { pool } = await startTestDb();
    const { layerId } = await seedDisplayWithLayer(pool);
    vi.mocked(fs.readFile).mockRejectedValueOnce(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));

    const res = await uploadsGet(
      new Request(`http://localhost/api/uploads/${layerId}`) as any,
      { params: Promise.resolve({ layerId }) },
    );
    expect(res.status).toBe(404);
  });
});
```

- [ ] **Step 2: Run to confirm serve tests fail**

```bash
npm test tests/integration/uploads-api.test.ts
```

Expected: the 4 new serve tests FAIL — route not found.

- [ ] **Step 3: Implement the serve route**

Create `src/app/api/uploads/[layerId]/route.ts`:

```typescript
import path from 'path';
import fs from 'fs/promises';
import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { displayLayers } from '@/lib/db/schema';
import { sanitizeSvg } from '@/lib/svg-sanitize';

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ layerId: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return new Response(null, { status: 401 });

  const { layerId } = await ctx.params;
  const db = getDb();
  const [layer] = await db
    .select()
    .from(displayLayers)
    .where(eq(displayLayers.id, layerId))
    .limit(1);

  if (!layer) return new Response(null, { status: 404 });

  const filePath = path.join(process.cwd(), layer.diagramUrl);
  let fileBytes: Buffer;
  try {
    fileBytes = await fs.readFile(filePath);
  } catch {
    return new Response(null, { status: 404 });
  }

  if (layer.diagramFormat === 'svg') {
    const sanitized = sanitizeSvg(fileBytes.toString('utf8'));
    return new Response(sanitized, {
      headers: {
        'Content-Type': 'image/svg+xml',
        'Cache-Control': 'private, max-age=3600',
      },
    });
  }

  const contentType = layer.diagramFormat === 'jpeg' ? 'image/jpeg' : 'image/png';
  return new Response(fileBytes, {
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'private, max-age=3600',
    },
  });
}
```

- [ ] **Step 4: Run all upload tests**

```bash
npm test tests/integration/uploads-api.test.ts
```

Expected: all 11 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/uploads/[layerId]/route.ts tests/integration/uploads-api.test.ts
git commit -m "feat: add authenticated file serve endpoint for diagram layers"
```

---

## Task 10: Display list + create API (TDD)

**Files:**
- Create: `src/app/api/displays/route.ts`
- Create: `tests/integration/displays-api.test.ts` (partial)

- [ ] **Step 1: Write failing tests**

Create `tests/integration/displays-api.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { startTestDb } from '../helpers/db';
import { hashPassword } from '@/lib/password';

vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({ user: { id: 'will-be-overridden', role: 'designer' } }),
}));

import { auth } from '@/lib/auth';
import { GET, POST } from '@/app/api/displays/route';

async function seedUser(role: string = 'designer') {
  const { pool } = await startTestDb();
  const hash = await hashPassword('pw12345678');
  const username = `user_${Math.random().toString(36).slice(2, 8)}`;
  const { rows: [u] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.users (username, email, password_hash, role)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [username, `${username}@x.com`, hash, role],
  );
  vi.mocked(auth).mockResolvedValue({ user: { id: u.id, role } } as any);
  return u.id;
}

function postReq(body: unknown) {
  return new Request('http://localhost/api/displays', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('GET /api/displays', () => {
  beforeEach(() => startTestDb());

  it('returns empty array when no displays exist', async () => {
    await seedUser('viewer');
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it('returns displays with baseLayerId null when no layer exists', async () => {
    const userId = await seedUser();
    const { pool } = await startTestDb();
    await pool.query(
      `INSERT INTO scada_app.displays (name, slug, created_by, updated_by)
       VALUES ('Plant', 'plant', $1, $1)`,
      [userId],
    );
    const res = await GET();
    const body = await res.json();
    expect(body).toHaveLength(1);
    expect(body[0].name).toBe('Plant');
    expect(body[0].baseLayerId).toBeNull();
  });

  it('returns 401 when unauthenticated', async () => {
    vi.mocked(auth).mockResolvedValueOnce(null);
    const res = await GET();
    expect(res.status).toBe(401);
  });
});

describe('POST /api/displays', () => {
  beforeEach(() => startTestDb());

  it('creates a display with auto-generated slug', async () => {
    await seedUser();
    const res = await POST(postReq({ name: 'Chiller Plant' }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.slug).toBe('chiller-plant');
    expect(body.name).toBe('Chiller Plant');
    expect(body.status).toBe('draft');
  });

  it('accepts a custom slug override', async () => {
    await seedUser();
    const res = await POST(postReq({ name: 'Test', slug: 'my-custom-slug' }));
    expect(res.status).toBe(201);
    expect((await res.json()).slug).toBe('my-custom-slug');
  });

  it('returns 409 when slug already taken', async () => {
    await seedUser();
    await POST(postReq({ name: 'Duplicate', slug: 'dup' }));
    const res = await POST(postReq({ name: 'Other', slug: 'dup' }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('slug_taken');
  });

  it('returns 403 for viewer role', async () => {
    await seedUser('viewer');
    const res = await POST(postReq({ name: 'Forbidden' }));
    expect(res.status).toBe(403);
  });

  it('returns 400 for missing name', async () => {
    await seedUser();
    const res = await POST(postReq({ description: 'oops' }));
    expect(res.status).toBe(400);
  });
});
```

- [ ] **Step 2: Run to confirm they fail**

```bash
npm test tests/integration/displays-api.test.ts
```

Expected: FAIL — route not found.

- [ ] **Step 3: Implement**

Create `src/app/api/displays/route.ts`:

```typescript
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { displays, displayLayers } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';
import { generateSlug } from '@/lib/slug';

const CreateBody = z.object({
  name: z.string().min(1).max(255),
  description: z.string().optional(),
  displayGroup: z.string().max(255).optional(),
  slug: z.string().regex(/^[a-z0-9-]+$/).optional(),
});

export async function GET(): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });

  const db = getDb();
  const rows = await db
    .select({
      id: displays.id,
      name: displays.name,
      slug: displays.slug,
      displayGroup: displays.displayGroup,
      sortOrder: displays.sortOrder,
      status: displays.status,
      updatedAt: displays.updatedAt,
    })
    .from(displays)
    .orderBy(displays.displayGroup, displays.sortOrder, displays.name);

  const layerRows = await db
    .select({ displayId: displayLayers.displayId, id: displayLayers.id })
    .from(displayLayers)
    .where(eq(displayLayers.isBase, true));

  const baseLayerMap = new Map(layerRows.map((r) => [r.displayId, r.id]));

  return Response.json(
    rows.map((r) => ({ ...r, baseLayerId: baseLayerMap.get(r.id) ?? null })),
  );
}

export async function POST(req: Request): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'designer')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ error: 'invalid_json' }, { status: 400 });
  }

  const parsed = CreateBody.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: 'invalid_input', issues: parsed.error.flatten() }, { status: 400 });
  }

  const { name, description, displayGroup, slug: slugOverride } = parsed.data;
  const slug = slugOverride ?? generateSlug(name);
  const db = getDb();

  try {
    const [created] = await db
      .insert(displays)
      .values({
        name,
        slug,
        description: description ?? null,
        displayGroup: displayGroup ?? null,
        createdBy: session.user.id,
        updatedBy: session.user.id,
      })
      .returning();
    return Response.json(created, { status: 201 });
  } catch (e: unknown) {
    if (e && typeof e === 'object' && 'code' in e && (e as { code: string }).code === '23505') {
      return Response.json({ error: 'slug_taken' }, { status: 409 });
    }
    throw e;
  }
}
```

- [ ] **Step 4: Run tests**

```bash
npm test tests/integration/displays-api.test.ts
```

Expected: all 8 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/displays/route.ts tests/integration/displays-api.test.ts
git commit -m "feat: add display list and create API endpoints"
```

---

## Task 11: Display detail, update, delete API (TDD)

**Files:**
- Create: `src/app/api/displays/[id]/route.ts`
- Modify: `tests/integration/displays-api.test.ts` (append tests)

- [ ] **Step 1: Append failing tests to displays-api.test.ts**

At the end of `tests/integration/displays-api.test.ts`, add:

```typescript
import { GET as getById, PUT, DELETE } from '@/app/api/displays/[id]/route';

async function seedDisplay(userId: string, name = 'Test Display', slug = 'test-display') {
  const { pool } = await startTestDb();
  const { rows: [d] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.displays (name, slug, created_by, updated_by)
     VALUES ($1, $2, $3, $3) RETURNING id`,
    [name, slug, userId],
  );
  return d.id;
}

function ctx(id: string) {
  return { params: Promise.resolve({ id }) };
}

describe('GET /api/displays/[id]', () => {
  beforeEach(() => startTestDb());

  it('returns display by slug with empty layers array', async () => {
    const userId = await seedUser();
    await seedDisplay(userId, 'Pump Room', 'pump-room');
    const res = await getById(new Request('http://localhost') as any, ctx('pump-room'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.slug).toBe('pump-room');
    expect(body.layers).toEqual([]);
  });

  it('returns display by UUID', async () => {
    const userId = await seedUser();
    const displayId = await seedDisplay(userId, 'Boiler', 'boiler');
    const res = await getById(new Request('http://localhost') as any, ctx(displayId));
    expect(res.status).toBe(200);
    expect((await res.json()).id).toBe(displayId);
  });

  it('returns 404 for unknown slug', async () => {
    await seedUser();
    const res = await getById(new Request('http://localhost') as any, ctx('no-such-slug'));
    expect(res.status).toBe(404);
  });
});

describe('PUT /api/displays/[id]', () => {
  beforeEach(() => startTestDb());

  it('updates display name and slug', async () => {
    const userId = await seedUser();
    const displayId = await seedDisplay(userId);
    const req = new Request('http://localhost', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Renamed', slug: 'renamed' }),
    });
    const res = await PUT(req as any, ctx(displayId));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.name).toBe('Renamed');
    expect(body.slug).toBe('renamed');
  });

  it('returns 403 for viewer', async () => {
    await seedUser('viewer');
    const req = new Request('http://localhost', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'X' }),
    });
    const res = await PUT(req as any, ctx('any-id'));
    expect(res.status).toBe(403);
  });
});

describe('DELETE /api/displays/[id]', () => {
  beforeEach(() => startTestDb());

  it('deletes display and returns 204', async () => {
    const userId = await seedUser('admin');
    const displayId = await seedDisplay(userId);
    const res = await DELETE(new Request('http://localhost') as any, ctx(displayId));
    expect(res.status).toBe(204);
    const { pool } = await startTestDb();
    const { rows } = await pool.query('SELECT id FROM scada_app.displays WHERE id=$1', [displayId]);
    expect(rows).toHaveLength(0);
  });

  it('returns 403 for designer (admin-only endpoint)', async () => {
    await seedUser('designer');
    const res = await DELETE(new Request('http://localhost') as any, ctx('any-id'));
    expect(res.status).toBe(403);
  });

  it('returns 404 for unknown id', async () => {
    await seedUser('admin');
    const res = await DELETE(
      new Request('http://localhost') as any,
      ctx('00000000-0000-0000-0000-000000000000'),
    );
    expect(res.status).toBe(404);
  });
});
```

- [ ] **Step 2: Run to confirm new tests fail**

```bash
npm test tests/integration/displays-api.test.ts
```

Expected: the 8 existing tests pass; the 9 new tests FAIL — route not found.

- [ ] **Step 3: Implement**

Create `src/app/api/displays/[id]/route.ts`:

```typescript
import { z } from 'zod';
import { eq, or } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { displays, displayLayers } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const UpdateBody = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().optional(),
  displayGroup: z.string().max(255).optional(),
  sortOrder: z.number().int().optional(),
  slug: z.string().regex(/^[a-z0-9-]+$/).optional(),
});

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });

  const { id } = await ctx.params;
  const db = getDb();

  const isUuid = UUID_RE.test(id);
  const [display] = await db
    .select()
    .from(displays)
    .where(isUuid ? eq(displays.id, id) : eq(displays.slug, id))
    .limit(1);

  if (!display) return Response.json({ error: 'not_found' }, { status: 404 });

  const layers = await db
    .select()
    .from(displayLayers)
    .where(eq(displayLayers.displayId, display.id))
    .orderBy(displayLayers.layerOrder);

  return Response.json({ ...display, layers });
}

export async function PUT(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'designer')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  const { id } = await ctx.params;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ error: 'invalid_json' }, { status: 400 });
  }

  const parsed = UpdateBody.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: 'invalid_input', issues: parsed.error.flatten() }, { status: 400 });
  }

  const db = getDb();
  try {
    const [updated] = await db
      .update(displays)
      .set({ ...parsed.data, updatedBy: session.user.id, updatedAt: new Date() })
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
}

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'admin')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  const { id } = await ctx.params;
  const db = getDb();
  const [deleted] = await db
    .delete(displays)
    .where(eq(displays.id, id))
    .returning({ id: displays.id });

  if (!deleted) return Response.json({ error: 'not_found' }, { status: 404 });
  return new Response(null, { status: 204 });
}
```

- [ ] **Step 4: Run all display tests**

```bash
npm test tests/integration/displays-api.test.ts
```

Expected: all 17 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/displays/[id]/route.ts tests/integration/displays-api.test.ts
git commit -m "feat: add display detail, update, and delete API endpoints"
```

---

## Task 12: Layer creation API (TDD)

**Files:**
- Create: `src/app/api/displays/[id]/layers/route.ts`
- Modify: `tests/integration/displays-api.test.ts` (append tests)

- [ ] **Step 1: Append failing tests**

At the end of `tests/integration/displays-api.test.ts`, add:

```typescript
import { POST as postLayer } from '@/app/api/displays/[id]/layers/route';
import fs from 'fs/promises';

// Mock fs so layer creation can check file existence
vi.mock('fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('fs/promises')>();
  return { ...actual, access: vi.fn().mockResolvedValue(undefined) };
});

describe('POST /api/displays/[id]/layers', () => {
  beforeEach(async () => {
    await startTestDb();
    vi.clearAllMocks();
    vi.mocked(fs.access).mockResolvedValue(undefined); // file exists by default
  });

  it('creates a base layer and updates displays.diagram_url', async () => {
    const userId = await seedUser();
    const displayId = await seedDisplay(userId);
    const fileId = '11111111-1111-1111-1111-111111111111';
    const req = new Request('http://localhost', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ fileId, format: 'svg', width: 800, height: 600 }),
    });
    const res = await postLayer(req as any, ctx(displayId));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.isBase).toBe(true);
    expect(body.diagramFormat).toBe('svg');

    const { pool } = await startTestDb();
    const { rows } = await pool.query(
      'SELECT diagram_width, diagram_height FROM scada_app.displays WHERE id=$1',
      [displayId],
    );
    expect(rows[0].diagram_width).toBe(800);
    expect(rows[0].diagram_height).toBe(600);
  });

  it('returns 404 when upload file does not exist on disk', async () => {
    const userId = await seedUser();
    const displayId = await seedDisplay(userId);
    vi.mocked(fs.access).mockRejectedValueOnce(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
    const req = new Request('http://localhost', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ fileId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', format: 'svg' }),
    });
    const res = await postLayer(req as any, ctx(displayId));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe('upload_not_found');
  });

  it('returns 403 for viewer', async () => {
    await seedUser('viewer');
    const req = new Request('http://localhost', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ fileId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', format: 'svg' }),
    });
    const res = await postLayer(req as any, ctx('any-id'));
    expect(res.status).toBe(403);
  });
});
```

- [ ] **Step 2: Run to confirm new tests fail**

```bash
npm test tests/integration/displays-api.test.ts
```

Expected: existing 17 pass; 3 new FAIL.

- [ ] **Step 3: Implement**

Create `src/app/api/displays/[id]/layers/route.ts`:

```typescript
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import fs from 'fs/promises';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { displays, displayLayers } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';
import { fileIdToPath, fileIdToRelUrl } from '@/lib/upload-paths';
import type { DiagramFormat } from '@/lib/upload-validate';

const CreateLayerBody = z.object({
  fileId: z.string().uuid(),
  format: z.enum(['svg', 'png', 'jpeg']),
  width: z.number().int().positive().nullable().optional(),
  height: z.number().int().positive().nullable().optional(),
  name: z.string().max(255).optional(),
});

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

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ error: 'invalid_json' }, { status: 400 });
  }

  const parsed = CreateLayerBody.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: 'invalid_input', issues: parsed.error.flatten() }, { status: 400 });
  }

  const { fileId, format, width = null, height = null, name } = parsed.data;

  const filePath = fileIdToPath(fileId, format as DiagramFormat);
  try {
    await fs.access(filePath);
  } catch {
    return Response.json({ error: 'upload_not_found' }, { status: 404 });
  }

  const db = getDb();
  const [display] = await db
    .select({ id: displays.id })
    .from(displays)
    .where(eq(displays.id, displayId))
    .limit(1);
  if (!display) return Response.json({ error: 'display_not_found' }, { status: 404 });

  const relUrl = fileIdToRelUrl(fileId, format as DiagramFormat);

  const [layer] = await db
    .insert(displayLayers)
    .values({
      displayId,
      name: name ?? 'Base layer',
      diagramUrl: relUrl,
      diagramFormat: format,
      layerOrder: 0,
      isBase: true,
    })
    .returning();

  await db
    .update(displays)
    .set({
      diagramUrl: relUrl,
      diagramWidth: width ?? null,
      diagramHeight: height ?? null,
      updatedBy: session.user.id,
      updatedAt: new Date(),
    })
    .where(eq(displays.id, displayId));

  return Response.json(layer, { status: 201 });
}
```

- [ ] **Step 4: Run all display tests**

```bash
npm test tests/integration/displays-api.test.ts
```

Expected: all 20 tests pass.

- [ ] **Step 5: Run full test suite**

```bash
npm test
```

Expected: all tests pass, no regressions.

- [ ] **Step 6: Commit**

```bash
git add src/app/api/displays/[id]/layers/route.ts tests/integration/displays-api.test.ts
git commit -m "feat: add layer creation endpoint with displays.diagram_url sync"
```

---

## Task 13: Display list page (UI)

**Files:**
- Replace: `src/app/displays/page.tsx`
- Create: `src/app/displays/_components/DisplayCard.tsx`
- Create: `src/app/displays/_components/NewDisplayDialog.tsx`

No automated tests (RSC + client UI). Verify manually after implementation.

- [ ] **Step 1: Create DisplayCard component**

Create `src/app/displays/_components/DisplayCard.tsx`:

```tsx
import Link from 'next/link';

interface Props {
  display: {
    id: string;
    name: string;
    slug: string;
    displayGroup: string | null;
    status: string;
    updatedAt: Date;
    baseLayerId: string | null;
  };
}

export default function DisplayCard({ display }: Props) {
  const { name, slug, status, updatedAt, baseLayerId } = display;
  return (
    <Link
      href={`/displays/${slug}`}
      className="block rounded border bg-white hover:border-blue-400 transition-colors overflow-hidden"
    >
      <div className="h-32 bg-gray-50 flex items-center justify-center overflow-hidden">
        {baseLayerId ? (
          <img
            src={`/api/uploads/${baseLayerId}`}
            alt={name}
            className="w-full h-full object-contain"
          />
        ) : (
          <span className="text-xs text-gray-400">No diagram</span>
        )}
      </div>
      <div className="p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium text-sm truncate">{name}</span>
          <span
            className={`shrink-0 text-xs px-1.5 py-0.5 rounded ${
              status === 'published'
                ? 'bg-blue-100 text-blue-700'
                : 'bg-gray-100 text-gray-500'
            }`}
          >
            {status}
          </span>
        </div>
        <p className="text-xs text-gray-400 mt-1">
          Updated {new Date(updatedAt).toLocaleDateString()}
        </p>
      </div>
    </Link>
  );
}
```

- [ ] **Step 2: Create NewDisplayDialog component**

Create `src/app/displays/_components/NewDisplayDialog.tsx`:

```tsx
'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';

export default function NewDisplayDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(undefined);
    try {
      const res = await fetch('/api/displays', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, description: description || undefined }),
      });
      if (res.status === 409) { setError('A display with this name already exists'); return; }
      if (!res.ok) { setError('Failed to create display'); return; }
      const display = await res.json();
      router.push(`/displays/${display.slug}`);
    } finally {
      setPending(false);
    }
  }

  if (!open) return <Button onClick={() => setOpen(true)}>New Display</Button>;

  return (
    <form onSubmit={submit} className="grid w-full max-w-sm gap-2 rounded border bg-white p-3">
      <h2 className="font-semibold">New display</h2>
      <Input
        placeholder="Display name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        required
      />
      <Input
        placeholder="Description (optional)"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
      />
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending || !name.trim()}>
          {pending ? 'Creating…' : 'Create'}
        </Button>
      </div>
    </form>
  );
}
```

- [ ] **Step 3: Replace display list page**

Replace `src/app/displays/page.tsx` with:

```tsx
import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { displays, displayLayers } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';
import AppShell from '@/components/AppShell';
import DisplayCard from './_components/DisplayCard';
import NewDisplayDialog from './_components/NewDisplayDialog';

export default async function DisplaysPage() {
  const session = await auth();
  if (!session?.user) return null;

  const db = getDb();
  const rows = await db
    .select({
      id: displays.id,
      name: displays.name,
      slug: displays.slug,
      displayGroup: displays.displayGroup,
      sortOrder: displays.sortOrder,
      status: displays.status,
      updatedAt: displays.updatedAt,
    })
    .from(displays)
    .orderBy(displays.displayGroup, displays.sortOrder, displays.name);

  const baseLayers = await db
    .select({ displayId: displayLayers.displayId, id: displayLayers.id })
    .from(displayLayers)
    .where(eq(displayLayers.isBase, true));

  const baseLayerMap = new Map(baseLayers.map((l) => [l.displayId, l.id]));

  const grouped = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = row.displayGroup ?? '';
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(row);
  }

  // Sort: named groups first (alphabetical), then ungrouped
  const sortedGroups = [...grouped.entries()].sort(([a], [b]) => {
    if (a === '' && b !== '') return 1;
    if (a !== '' && b === '') return -1;
    return a.localeCompare(b);
  });

  const isDesigner = hasRole(session.user.role, 'designer');

  return (
    <AppShell user={{ name: session.user.name ?? '', role: session.user.role }}>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Displays</h1>
        {isDesigner && <NewDisplayDialog />}
      </div>

      {rows.length === 0 && (
        <p className="text-gray-500">
          No displays yet.{isDesigner ? ' Click "New Display" to get started.' : ''}
        </p>
      )}

      {sortedGroups.map(([group, items]) => (
        <div key={group} className="mb-8">
          {group && (
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-400">
              {group}
            </h2>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((d) => (
              <DisplayCard
                key={d.id}
                display={{ ...d, baseLayerId: baseLayerMap.get(d.id) ?? null }}
              />
            ))}
          </div>
        </div>
      ))}
    </AppShell>
  );
}
```

- [ ] **Step 4: Typecheck**

```bash
npm run typecheck
```

Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add src/app/displays/page.tsx src/app/displays/_components/
git commit -m "feat: add display list page with grouped card grid"
```

---

## Task 14: Display viewer page (UI)

**Files:**
- Create: `src/app/displays/[slug]/page.tsx`
- Create: `src/app/displays/[slug]/DisplayViewer.tsx`

No automated tests (canvas interaction). Verify manually.

- [ ] **Step 1: Create the client viewer component**

Create `src/app/displays/[slug]/DisplayViewer.tsx`:

```tsx
'use client';
import { useEffect, useState } from 'react';
import { TransformWrapper, TransformComponent } from 'react-zoom-pan-pinch';

interface Layer {
  id: string;
  diagramFormat: string;
  diagramUrl: string;
}

interface DisplayData {
  id: string;
  name: string;
  slug: string;
  diagramWidth: number | null;
  diagramHeight: number | null;
  status: string;
  layers: Layer[];
}

interface Props {
  slug: string;
  userRole: string;
}

export default function DisplayViewer({ slug, userRole }: Props) {
  const [display, setDisplay] = useState<DisplayData | null>(null);
  const [svgContent, setSvgContent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);

  const isDesigner = userRole === 'designer' || userRole === 'admin';

  useEffect(() => {
    fetch(`/api/displays/${slug}`)
      .then(async (res) => {
        if (res.status === 404) { setError('Display not found'); return; }
        if (!res.ok) { setError('Failed to load display'); return; }
        const data: DisplayData = await res.json();
        setDisplay(data);

        const base = data.layers.find((l) => l.diagramFormat === 'svg');
        if (base) {
          const svgRes = await fetch(`/api/uploads/${base.id}`);
          if (svgRes.ok) setSvgContent(await svgRes.text());
        }
      })
      .catch(() => setError('Network error'));
  }, [slug]);

  if (error) {
    return (
      <div className="flex h-full items-center justify-center text-red-600 text-sm">{error}</div>
    );
  }

  if (!display) {
    return <div className="flex h-full items-center justify-center text-gray-400 text-sm">Loading…</div>;
  }

  const anyBaseLayer = display.layers[0] ?? null;
  const canvasW = display.diagramWidth ?? 1200;
  const canvasH = display.diagramHeight ?? 900;

  return (
    <div className="flex h-full flex-col">
      {/* Toolbar */}
      <div className="flex shrink-0 items-center gap-2 border-b bg-white px-3 py-2">
        <span className="font-medium text-sm">{display.name}</span>
        <span
          className={`text-xs px-1.5 py-0.5 rounded ${
            display.status === 'published' ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-500'
          }`}
        >
          {display.status}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {isDesigner && (
            <button
              onClick={() => setEditMode((e) => !e)}
              className={`rounded px-2 py-1 text-xs font-medium transition-colors ${
                editMode
                  ? 'bg-blue-600 text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              {editMode ? 'Editing' : 'Edit'}
            </button>
          )}
        </div>
      </div>

      {editMode && (
        <div className="shrink-0 bg-blue-50 border-b border-blue-200 px-3 py-1.5 text-xs text-blue-700">
          Edit mode — tag placement available in Phase 3
        </div>
      )}

      {/* Canvas */}
      <div className="relative flex-1 overflow-hidden bg-gray-200">
        {display.layers.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-gray-500 text-sm">
            <p>No diagram uploaded yet.</p>
            {isDesigner && (
              <UploadArea displayId={display.id} onUploaded={() => window.location.reload()} />
            )}
          </div>
        ) : (
          <TransformWrapper initialScale={1} minScale={0.05} maxScale={20} centerOnInit>
            <TransformComponent
              wrapperStyle={{ width: '100%', height: '100%' }}
              contentStyle={{ width: canvasW, height: canvasH }}
            >
              <div style={{ width: canvasW, height: canvasH, position: 'relative' }}>
                {svgContent ? (
                  <div
                    className="absolute inset-0"
                    dangerouslySetInnerHTML={{ __html: svgContent }}
                  />
                ) : anyBaseLayer ? (
                  // SVG rendered as <img> is safe (no script execution) and serves as fallback
                  // when the inline SVG fetch failed, plus handles PNG/JPEG layers
                  <img
                    src={`/api/uploads/${anyBaseLayer.id}`}
                    alt={display.name}
                    className="absolute inset-0 w-full h-full object-contain"
                    draggable={false}
                  />
                ) : null}
                {/* Phase 3: <TagOverlay /> goes here */}
              </div>
            </TransformComponent>
          </TransformWrapper>
        )}
      </div>
    </div>
  );
}

function UploadArea({ displayId, onUploaded }: { displayId: string; onUploaded: () => void }) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File) {
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const uploadRes = await fetch('/api/upload/diagram', { method: 'POST', body: form });
      if (!uploadRes.ok) {
        const body = await uploadRes.json();
        setError(body.error ?? 'Upload failed');
        return;
      }
      const { fileId, format, width, height } = await uploadRes.json();
      const layerRes = await fetch(`/api/displays/${displayId}/layers`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ fileId, format, width, height }),
      });
      if (!layerRes.ok) { setError('Failed to attach diagram'); return; }
      onUploaded();
    } finally {
      setUploading(false);
    }
  }

  return (
    <label className="cursor-pointer rounded border-2 border-dashed border-gray-300 px-6 py-4 text-center hover:border-blue-400">
      <input
        type="file"
        accept=".svg,.png,.jpg,.jpeg"
        className="hidden"
        disabled={uploading}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }}
      />
      {uploading ? 'Uploading…' : 'Click or drag a diagram here (SVG, PNG, JPEG — max 20 MB)'}
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </label>
  );
}
```

- [ ] **Step 2: Create the RSC shell**

Create `src/app/displays/[slug]/page.tsx`:

```tsx
import { auth } from '@/lib/auth';
import AppShell from '@/components/AppShell';
import DisplayViewer from './DisplayViewer';

export default async function DisplayPage(
  ctx: { params: Promise<{ slug: string }> },
) {
  const session = await auth();
  if (!session?.user) return null;

  const { slug } = await ctx.params;

  return (
    <AppShell
      user={{ name: session.user.name ?? '', role: session.user.role }}
      fullHeight
    >
      <DisplayViewer slug={slug} userRole={session.user.role} />
    </AppShell>
  );
}
```

- [ ] **Step 3: Add fullHeight prop to AppShell**

Open `src/components/AppShell.tsx`. Replace the entire file with:

```tsx
'use client';
import { signOut } from 'next-auth/react';
import Link from 'next/link';

export default function AppShell({
  user,
  children,
  fullHeight = false,
}: {
  user: { name: string; role: 'admin' | 'designer' | 'viewer' };
  children: React.ReactNode;
  fullHeight?: boolean;
}) {
  return (
    <div className={fullHeight ? 'flex h-screen flex-col bg-gray-50' : 'min-h-screen bg-gray-50'}>
      <header className="flex shrink-0 items-center justify-between border-b bg-white px-4 py-2">
        <div className="font-semibold">SCADA Display</div>
        <nav className="flex items-center gap-4 text-sm">
          <Link href="/displays" className="hover:underline">
            Displays
          </Link>
          {user.role === 'admin' && (
            <Link href="/admin/users" className="hover:underline">
              Admin
            </Link>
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
      <main className={fullHeight ? 'flex flex-1 flex-col overflow-hidden' : 'p-4'}>
        {children}
      </main>
    </div>
  );
}
```

- [ ] **Step 4: Typecheck**

```bash
npm run typecheck
```

Expected: no errors. If AppShell has prop type errors, fix them before committing.

- [ ] **Step 5: Run full test suite**

```bash
npm test
```

Expected: all tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/app/displays/[slug]/
git commit -m "feat: add display viewer page with zoom/pan canvas"
```

---

## Task 15: Smoke test the full flow

- [ ] **Step 1: Start the dev server**

```bash
npm run dev
```

- [ ] **Step 2: Log in as a designer**

Navigate to `http://localhost:3000/login`. Log in with designer credentials.

- [ ] **Step 3: Create a display**

Go to `/displays`. Click "New Display". Enter a name. Confirm you're redirected to the viewer and see the "No diagram uploaded yet" state.

- [ ] **Step 4: Upload an SVG diagram**

Drag an SVG file onto the upload area (or click to browse). Confirm:
- Upload succeeds
- Page refreshes and shows the diagram in the canvas
- Scroll wheel zooms; click-drag pans
- The thumbnail appears on the `/displays` list page

- [ ] **Step 5: Test edit mode toggle**

In the viewer, click "Edit". Confirm the blue "Editing" banner appears. Click again to exit.

- [ ] **Step 6: Test as viewer**

Log in as a viewer. Confirm `/displays` shows cards but no "New Display" button. Confirm the viewer page loads correctly. Confirm the "Edit" button is absent.

- [ ] **Step 7: Commit if all good**

```bash
git add -A
git commit -m "feat: Phase 2 complete — diagram upload, display CRUD, and viewer canvas"
```
