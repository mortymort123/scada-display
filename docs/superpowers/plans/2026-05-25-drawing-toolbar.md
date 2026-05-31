# Drawing Toolbar & Unified Canvas Element System — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the `react-zoom-pan-pinch` canvas with a React Flow canvas that lets designers draw 14 shape types, connect them with snapping connectors, style them via a property panel, and auto-save — all unified in the same z-ordered element system that Phase 3 tags will slot into.

**Architecture:** React Flow (`@xyflow/react`) handles pan/zoom, drag, z-ordering, and edge connection. The P&ID diagram is a locked background node at z-index 0; all shapes and future tags float above it as nodes. Two new DB tables (`display_elements`, `display_connectors`) store canvas state as % positions; full replace on save.

**Tech Stack:** `@xyflow/react` v12, Drizzle ORM, Vitest, Tailwind CSS, Next.js 15 App Router

**Spec:** `docs/superpowers/specs/2026-05-25-drawing-toolbar-design.md`

---

## File Map

**New source files:**
- `src/lib/canvas/percent-convert.ts` — `percentToPixels`, `pixelsToPercent`, width/height helpers
- `src/lib/canvas/db-to-flow.ts` — DB rows → React Flow nodes/edges
- `src/lib/canvas/flow-to-db.ts` — React Flow nodes/edges → DB payloads
- `src/lib/canvas/shape-paths.ts` — SVG render functions for all 14 shape types
- `src/app/api/displays/[id]/elements/route.ts` — GET + PUT
- `src/app/api/displays/[id]/elements/[elementId]/route.ts` — DELETE
- `src/app/displays/[slug]/canvas/DiagramCanvas.tsx` — outer React Flow canvas, view + edit modes
- `src/app/displays/[slug]/canvas/nodes/BackgroundNode.tsx` — locked P&ID diagram node
- `src/app/displays/[slug]/canvas/nodes/ShapeNode.tsx` — all 14 shape types, resize handles, connection handles
- `src/app/displays/[slug]/canvas/EditorToolbar.tsx` — Select / Shapes palette / Connector / Delete tools
- `src/app/displays/[slug]/canvas/PropertyPanel.tsx` — style editor for selected element
- `src/app/displays/[slug]/canvas/useCanvasSave.ts` — 1 s debounced auto-save hook

**Modified source files:**
- `src/lib/db/schema.ts` — add `displayElements`, `displayConnectors` tables + exported types
- `src/app/displays/[slug]/DisplayViewer.tsx` — replace `react-zoom-pan-pinch` with `DiagramCanvas`

**New test files:**
- `tests/unit/canvas/percent-convert.test.ts`
- `tests/unit/canvas/db-to-flow.test.ts`
- `tests/integration/elements-api.test.ts`

---

## Task 1: Install @xyflow/react, remove react-zoom-pan-pinch, add DB schema, run migration

**Files:**
- Modify: `package.json`
- Modify: `src/lib/db/schema.ts`
- New migration generated in `drizzle/`

- [ ] **Step 1: Swap packages**

```bash
npm install @xyflow/react
npm uninstall react-zoom-pan-pinch
```

Expected: both complete without errors.

- [ ] **Step 2: Add tables to schema**

Open `src/lib/db/schema.ts` and append after the last `export type` line:

```ts
export const displayElements = scadaApp.table('display_elements', {
  id: uuid('id').primaryKey().defaultRandom(),
  displayId: uuid('display_id')
    .references(() => displays.id, { onDelete: 'cascade' })
    .notNull(),
  elementType: varchar('element_type', { length: 50 }).notNull(),
  x: real('x').notNull(),
  y: real('y').notNull(),
  width: real('width').notNull(),
  height: real('height').notNull(),
  zIndex: integer('z_index').notNull().default(1),
  label: text('label'),
  style: jsonb('style').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const displayConnectors = scadaApp.table('display_connectors', {
  id: uuid('id').primaryKey().defaultRandom(),
  displayId: uuid('display_id')
    .references(() => displays.id, { onDelete: 'cascade' })
    .notNull(),
  sourceId: uuid('source_id').notNull(),
  targetId: uuid('target_id').notNull(),
  sourceHandle: varchar('source_handle', { length: 20 }),
  targetHandle: varchar('target_handle', { length: 20 }),
  label: text('label'),
  style: jsonb('style').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export type DisplayElement = typeof displayElements.$inferSelect;
export type NewDisplayElement = typeof displayElements.$inferInsert;
export type DisplayConnector = typeof displayConnectors.$inferSelect;
export type NewDisplayConnector = typeof displayConnectors.$inferInsert;
```

- [ ] **Step 3: Generate migration**

```bash
npm run migrate:generate
```

Expected: a new file appears under `drizzle/` (e.g. `0002_display_elements.sql`).

- [ ] **Step 4: Run migration**

```bash
npm run migrate
```

Expected: migration applied, no errors.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json src/lib/db/schema.ts drizzle/
git commit -m "feat: add display_elements and display_connectors schema; install @xyflow/react"
```

---

## Task 2: percent-convert utilities (TDD)

**Files:**
- Create: `src/lib/canvas/percent-convert.ts`
- Create: `tests/unit/canvas/percent-convert.test.ts`

- [ ] **Step 1: Write failing tests**

Create `tests/unit/canvas/percent-convert.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import {
  percentToPixels,
  pixelsToPercent,
  pctWidthToPixels,
  pctHeightToPixels,
  pixelWidthToPct,
  pixelHeightToPct,
} from '@/lib/canvas/percent-convert';

describe('percentToPixels', () => {
  it('converts 50% to centre of 1200x900 canvas', () => {
    expect(percentToPixels(50, 50, 1200, 900)).toEqual({ x: 600, y: 450 });
  });

  it('converts 0% to origin', () => {
    expect(percentToPixels(0, 0, 1200, 900)).toEqual({ x: 0, y: 0 });
  });

  it('converts 100% to canvas dimensions', () => {
    expect(percentToPixels(100, 100, 1200, 900)).toEqual({ x: 1200, y: 900 });
  });
});

describe('pixelsToPercent', () => {
  it('round-trips through percentToPixels', () => {
    const px = percentToPixels(25, 75, 800, 600);
    const pct = pixelsToPercent(px.x, px.y, 800, 600);
    expect(pct.x).toBeCloseTo(25);
    expect(pct.y).toBeCloseTo(75);
  });
});

describe('width/height helpers', () => {
  it('pctWidthToPixels converts 10% of 800 to 80', () => {
    expect(pctWidthToPixels(10, 800)).toBe(80);
  });
  it('pctHeightToPixels converts 20% of 600 to 120', () => {
    expect(pctHeightToPixels(20, 600)).toBe(120);
  });
  it('pixelWidthToPct converts 80px of 800 to 10', () => {
    expect(pixelWidthToPct(80, 800)).toBe(10);
  });
  it('pixelHeightToPct converts 120px of 600 to 20', () => {
    expect(pixelHeightToPct(120, 600)).toBe(20);
  });
});
```

- [ ] **Step 2: Run to verify failure**

```bash
npm test tests/unit/canvas/percent-convert.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 3: Implement the utilities**

Create `src/lib/canvas/percent-convert.ts`:

```ts
export function percentToPixels(
  xPct: number,
  yPct: number,
  diagramWidth: number,
  diagramHeight: number,
): { x: number; y: number } {
  return { x: (xPct / 100) * diagramWidth, y: (yPct / 100) * diagramHeight };
}

export function pixelsToPercent(
  xPx: number,
  yPx: number,
  diagramWidth: number,
  diagramHeight: number,
): { x: number; y: number } {
  return { x: (xPx / diagramWidth) * 100, y: (yPx / diagramHeight) * 100 };
}

export function pctWidthToPixels(widthPct: number, diagramWidth: number): number {
  return (widthPct / 100) * diagramWidth;
}

export function pctHeightToPixels(heightPct: number, diagramHeight: number): number {
  return (heightPct / 100) * diagramHeight;
}

export function pixelWidthToPct(widthPx: number, diagramWidth: number): number {
  return (widthPx / diagramWidth) * 100;
}

export function pixelHeightToPct(heightPx: number, diagramHeight: number): number {
  return (heightPx / diagramHeight) * 100;
}
```

- [ ] **Step 4: Run tests**

```bash
npm test tests/unit/canvas/percent-convert.test.ts
```

Expected: all 8 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/canvas/percent-convert.ts tests/unit/canvas/percent-convert.test.ts
git commit -m "feat: add percent-convert canvas utilities"
```

---

## Task 3: db-to-flow and flow-to-db utilities (TDD)

**Files:**
- Create: `src/lib/canvas/db-to-flow.ts`
- Create: `src/lib/canvas/flow-to-db.ts`
- Create: `tests/unit/canvas/db-to-flow.test.ts`

- [ ] **Step 1: Write failing tests**

Create `tests/unit/canvas/db-to-flow.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { dbElementToNode, dbConnectorToEdge, type ElementNodeData } from '@/lib/canvas/db-to-flow';
import { nodeToDbElement, edgeToDbConnector } from '@/lib/canvas/flow-to-db';
import type { Node, Edge } from '@xyflow/react';

const BASE_ELEMENT = {
  id: 'elem-1',
  displayId: 'disp-1',
  elementType: 'rect',
  x: 25,
  y: 50,
  width: 10,
  height: 20,
  zIndex: 2,
  label: 'Pump',
  style: { fill: '#fff', stroke: '#000' },
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('dbElementToNode', () => {
  it('converts position from % to pixels', () => {
    const node = dbElementToNode(BASE_ELEMENT, 800, 600);
    expect(node.position).toEqual({ x: 200, y: 300 });
  });

  it('converts size from % to pixels', () => {
    const node = dbElementToNode(BASE_ELEMENT, 800, 600);
    expect(node.style).toMatchObject({ width: 80, height: 120 });
  });

  it('sets node type to "shape"', () => {
    const node = dbElementToNode(BASE_ELEMENT, 800, 600);
    expect(node.type).toBe('shape');
  });

  it('copies label, style, shapeType into data', () => {
    const node = dbElementToNode(BASE_ELEMENT, 800, 600);
    expect(node.data.label).toBe('Pump');
    expect(node.data.shapeType).toBe('rect');
    expect(node.data.style).toEqual({ fill: '#fff', stroke: '#000' });
  });

  it('sets zIndex from element', () => {
    const node = dbElementToNode(BASE_ELEMENT, 800, 600);
    expect(node.zIndex).toBe(2);
  });
});

describe('dbConnectorToEdge', () => {
  const conn = {
    id: 'conn-1',
    displayId: 'disp-1',
    sourceId: 'elem-1',
    targetId: 'elem-2',
    sourceHandle: 'right',
    targetHandle: 'left',
    label: 'flow',
    style: { stroke: '#333' },
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  it('maps source/target ids', () => {
    const edge = dbConnectorToEdge(conn);
    expect(edge.source).toBe('elem-1');
    expect(edge.target).toBe('elem-2');
  });

  it('maps handle positions', () => {
    const edge = dbConnectorToEdge(conn);
    expect(edge.sourceHandle).toBe('right');
    expect(edge.targetHandle).toBe('left');
  });
});

describe('round-trip: nodeToDbElement → dbElementToNode', () => {
  it('round-trips position and size within floating-point tolerance', () => {
    const node = dbElementToNode(BASE_ELEMENT, 800, 600);
    const payload = nodeToDbElement(node as Node<ElementNodeData>, 800, 600);
    expect(payload.x).toBeCloseTo(25);
    expect(payload.y).toBeCloseTo(50);
    expect(payload.width).toBeCloseTo(10);
    expect(payload.height).toBeCloseTo(20);
  });
});

describe('edgeToDbConnector', () => {
  it('maps ids and handles', () => {
    const edge: Edge = {
      id: 'e1',
      source: 'n1',
      target: 'n2',
      sourceHandle: 'top',
      targetHandle: 'bottom',
      label: 'label',
      data: { style: { stroke: '#000' } },
    };
    const payload = edgeToDbConnector(edge);
    expect(payload.sourceId).toBe('n1');
    expect(payload.targetId).toBe('n2');
    expect(payload.sourceHandle).toBe('top');
    expect(payload.label).toBe('label');
  });
});
```

- [ ] **Step 2: Run to verify failure**

```bash
npm test tests/unit/canvas/db-to-flow.test.ts
```

Expected: FAIL — modules not found.

- [ ] **Step 3: Implement db-to-flow.ts**

Create `src/lib/canvas/db-to-flow.ts`:

```ts
import type { Node, Edge } from '@xyflow/react';
import type { DisplayElement, DisplayConnector } from '@/lib/db/schema';
import {
  percentToPixels,
  pctWidthToPixels,
  pctHeightToPixels,
} from './percent-convert';

export interface ElementNodeData {
  label: string | null;
  style: Record<string, unknown>;
  shapeType: string;
  [key: string]: unknown;
}

export function dbElementToNode(
  el: DisplayElement,
  diagramWidth: number,
  diagramHeight: number,
): Node<ElementNodeData> {
  const position = percentToPixels(el.x, el.y, diagramWidth, diagramHeight);
  return {
    id: el.id,
    type: 'shape',
    position,
    data: {
      label: el.label ?? null,
      style: (el.style as Record<string, unknown>) ?? {},
      shapeType: el.elementType,
    },
    zIndex: el.zIndex,
    style: {
      width: pctWidthToPixels(el.width, diagramWidth),
      height: pctHeightToPixels(el.height, diagramHeight),
    },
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

- [ ] **Step 4: Implement flow-to-db.ts**

Create `src/lib/canvas/flow-to-db.ts`:

```ts
import type { Node, Edge } from '@xyflow/react';
import { pixelsToPercent, pixelWidthToPct, pixelHeightToPct } from './percent-convert';
import type { ElementNodeData } from './db-to-flow';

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
  node: Node<ElementNodeData>,
  diagramWidth: number,
  diagramHeight: number,
): DbElementPayload {
  const w = typeof node.style?.width === 'number' ? node.style.width : 120;
  const h = typeof node.style?.height === 'number' ? node.style.height : 80;
  const pct = pixelsToPercent(node.position.x, node.position.y, diagramWidth, diagramHeight);
  return {
    id: node.id,
    elementType: node.data.shapeType,
    x: pct.x,
    y: pct.y,
    width: pixelWidthToPct(w, diagramWidth),
    height: pixelHeightToPct(h, diagramHeight),
    zIndex: node.zIndex ?? 1,
    label: node.data.label ?? null,
    style: node.data.style ?? {},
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

- [ ] **Step 5: Run tests**

```bash
npm test tests/unit/canvas/db-to-flow.test.ts
```

Expected: all tests PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/canvas/db-to-flow.ts src/lib/canvas/flow-to-db.ts tests/unit/canvas/db-to-flow.test.ts
git commit -m "feat: add db-to-flow and flow-to-db canvas mapping utilities"
```

---

## Task 4: Elements API — GET + PUT (TDD)

**Files:**
- Create: `src/app/api/displays/[id]/elements/route.ts`
- Create: `tests/integration/elements-api.test.ts`

- [ ] **Step 1: Write failing tests**

Create `tests/integration/elements-api.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { startTestDb } from '../helpers/db';
import { hashPassword } from '@/lib/password';

vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({ user: { id: 'placeholder', role: 'designer' } }),
}));

import { auth } from '@/lib/auth';
import { GET, PUT } from '@/app/api/displays/[id]/elements/route';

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

async function seedDisplay(userId: string) {
  const { pool } = await startTestDb();
  const { rows: [d] } = await pool.query<{ id: string }>(
    `INSERT INTO scada_app.displays (name, slug, created_by, updated_by, diagram_width, diagram_height)
     VALUES ('Test', 'test-disp', $1, $1, 1200, 900) RETURNING id`,
    [userId],
  );
  return d.id;
}

function ctx(id: string) {
  return { params: Promise.resolve({ id }) };
}

function putReq(id: string, body: unknown) {
  return new Request(`http://localhost/api/displays/${id}/elements`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const ELEMENT = {
  id: '11111111-1111-1111-1111-111111111111',
  elementType: 'rect',
  x: 10, y: 20, width: 15, height: 10,
  zIndex: 1, label: 'Tank', style: { fill: '#eee' },
};

const CONNECTOR = {
  id: '22222222-2222-2222-2222-222222222222',
  sourceId: '11111111-1111-1111-1111-111111111111',
  targetId: '33333333-3333-3333-3333-333333333333',
  sourceHandle: 'right', targetHandle: 'left',
  label: null, style: {},
};

describe('GET /api/displays/:id/elements', () => {
  beforeEach(() => startTestDb());

  it('returns empty arrays for new display', async () => {
    const userId = await seedUser('viewer');
    const displayId = await seedDisplay(userId);
    const res = await GET(new Request('http://localhost') as any, ctx(displayId));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.elements).toEqual([]);
    expect(body.connectors).toEqual([]);
  });

  it('returns 401 for unauthenticated request', async () => {
    vi.mocked(auth).mockResolvedValueOnce(null);
    const res = await GET(new Request('http://localhost') as any, ctx('any'));
    expect(res.status).toBe(401);
  });
});

describe('PUT /api/displays/:id/elements', () => {
  beforeEach(() => startTestDb());

  it('inserts elements and connectors, then GET returns them', async () => {
    const userId = await seedUser();
    const displayId = await seedDisplay(userId);

    const putRes = await PUT(
      putReq(displayId, { elements: [ELEMENT], connectors: [] }),
      ctx(displayId),
    );
    expect(putRes.status).toBe(200);

    const getRes = await GET(new Request('http://localhost') as any, ctx(displayId));
    const body = await getRes.json();
    expect(body.elements).toHaveLength(1);
    expect(body.elements[0].elementType).toBe('rect');
    expect(body.elements[0].label).toBe('Tank');
  });

  it('replaces all elements on second PUT', async () => {
    const userId = await seedUser();
    const displayId = await seedDisplay(userId);

    await PUT(putReq(displayId, { elements: [ELEMENT], connectors: [] }), ctx(displayId));

    const newEl = { ...ELEMENT, id: '44444444-4444-4444-4444-444444444444', label: 'Pump' };
    await PUT(putReq(displayId, { elements: [newEl], connectors: [] }), ctx(displayId));

    const getRes = await GET(new Request('http://localhost') as any, ctx(displayId));
    const body = await getRes.json();
    expect(body.elements).toHaveLength(1);
    expect(body.elements[0].label).toBe('Pump');
  });

  it('returns 403 for viewer role', async () => {
    await seedUser('viewer');
    const res = await PUT(putReq('any', { elements: [], connectors: [] }), ctx('any'));
    expect(res.status).toBe(403);
  });

  it('returns 401 for unauthenticated', async () => {
    vi.mocked(auth).mockResolvedValueOnce(null);
    const res = await PUT(putReq('any', { elements: [], connectors: [] }), ctx('any'));
    expect(res.status).toBe(401);
  });
});
```

- [ ] **Step 2: Run to verify failure**

```bash
npm test tests/integration/elements-api.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 3: Implement the route**

Create `src/app/api/displays/[id]/elements/route.ts`:

```ts
import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { displayElements, displayConnectors } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';
import type { DbElementPayload, DbConnectorPayload } from '@/lib/canvas/flow-to-db';

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });

  const { id } = await ctx.params;
  const db = getDb();

  const elements = await db
    .select()
    .from(displayElements)
    .where(eq(displayElements.displayId, id));

  const connectors = await db
    .select()
    .from(displayConnectors)
    .where(eq(displayConnectors.displayId, id));

  return Response.json({ elements, connectors });
}

export async function PUT(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role as any, 'designer')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  const { id } = await ctx.params;
  const body = (await req.json()) as {
    elements: DbElementPayload[];
    connectors: DbConnectorPayload[];
  };

  const db = getDb();

  await db.transaction(async (tx) => {
    await tx.delete(displayConnectors).where(eq(displayConnectors.displayId, id));
    await tx.delete(displayElements).where(eq(displayElements.displayId, id));

    if (body.elements.length > 0) {
      await tx.insert(displayElements).values(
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
        })),
      );
    }

    if (body.connectors.length > 0) {
      await tx.insert(displayConnectors).values(
        body.connectors.map((c) => ({
          id: c.id,
          displayId: id,
          sourceId: c.sourceId,
          targetId: c.targetId,
          sourceHandle: c.sourceHandle,
          targetHandle: c.targetHandle,
          label: c.label,
          style: c.style,
        })),
      );
    }
  });

  return Response.json({ ok: true });
}
```

- [ ] **Step 4: Run tests**

```bash
npm test tests/integration/elements-api.test.ts
```

Expected: GET and PUT tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/displays/[id]/elements/route.ts tests/integration/elements-api.test.ts
git commit -m "feat: add elements GET and PUT API endpoints"
```

---

## Task 5: Elements API — DELETE (TDD)

**Files:**
- Create: `src/app/api/displays/[id]/elements/[elementId]/route.ts`
- Modify: `tests/integration/elements-api.test.ts`

- [ ] **Step 1: Add DELETE tests**

Append to `tests/integration/elements-api.test.ts` (after the last `describe` block):

```ts
import { DELETE } from '@/app/api/displays/[id]/elements/[elementId]/route';

function ctxWithElement(id: string, elementId: string) {
  return { params: Promise.resolve({ id, elementId }) };
}

describe('DELETE /api/displays/:id/elements/:elementId', () => {
  beforeEach(() => startTestDb());

  it('deletes element and its connectors', async () => {
    const userId = await seedUser();
    const displayId = await seedDisplay(userId);

    await PUT(putReq(displayId, { elements: [ELEMENT], connectors: [] }), ctx(displayId));

    const delRes = await DELETE(
      new Request('http://localhost') as any,
      ctxWithElement(displayId, ELEMENT.id),
    );
    expect(delRes.status).toBe(204);

    const getRes = await GET(new Request('http://localhost') as any, ctx(displayId));
    const body = await getRes.json();
    expect(body.elements).toHaveLength(0);
  });

  it('returns 403 for viewer role', async () => {
    await seedUser('viewer');
    const res = await DELETE(
      new Request('http://localhost') as any,
      ctxWithElement('any', 'any'),
    );
    expect(res.status).toBe(403);
  });

  it('returns 204 even when element does not exist (idempotent)', async () => {
    await seedUser();
    const res = await DELETE(
      new Request('http://localhost') as any,
      ctxWithElement('any', '00000000-0000-0000-0000-000000000000'),
    );
    expect(res.status).toBe(204);
  });
});
```

- [ ] **Step 2: Run to verify failure**

```bash
npm test tests/integration/elements-api.test.ts
```

Expected: DELETE tests FAIL — module not found.

- [ ] **Step 3: Implement the DELETE route**

Create `src/app/api/displays/[id]/elements/[elementId]/route.ts`:

```ts
import { or, eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { displayElements, displayConnectors } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string; elementId: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role as any, 'designer')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  const { elementId } = await ctx.params;
  const db = getDb();

  await db.transaction(async (tx) => {
    await tx
      .delete(displayConnectors)
      .where(
        or(
          eq(displayConnectors.sourceId, elementId),
          eq(displayConnectors.targetId, elementId),
        ),
      );
    await tx.delete(displayElements).where(eq(displayElements.id, elementId));
  });

  return new Response(null, { status: 204 });
}
```

- [ ] **Step 4: Run all element API tests**

```bash
npm test tests/integration/elements-api.test.ts
```

Expected: all tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/displays/[id]/elements/[elementId]/route.ts tests/integration/elements-api.test.ts
git commit -m "feat: add elements DELETE API endpoint with connector cascade"
```

---

## Task 6: Shape SVG paths + BackgroundNode

**Files:**
- Create: `src/lib/canvas/shape-paths.ts`
- Create: `src/app/displays/[slug]/canvas/nodes/BackgroundNode.tsx`

- [ ] **Step 1: Create shape-paths.ts**

Create `src/lib/canvas/shape-paths.ts`:

```tsx
import React from 'react';

// All shapes render in a viewBox="0 0 100 100" SVG with preserveAspectRatio="none".
// Stroke and fill are applied by ShapeNode from the element style.

export type ShapeType =
  | 'rect' | 'rounded-rect' | 'square' | 'circle' | 'ellipse'
  | 'diamond' | 'triangle' | 'parallelogram' | 'trapezoid' | 'hexagon'
  | 'cylinder' | 'arrow' | 'line' | 'cloud';

export const SHAPE_TYPES: ShapeType[] = [
  'rect', 'rounded-rect', 'square', 'circle', 'ellipse',
  'diamond', 'triangle', 'parallelogram', 'trapezoid', 'hexagon',
  'cylinder', 'arrow', 'line', 'cloud',
];

export const SHAPE_LABELS: Record<ShapeType, string> = {
  rect: 'Rect', 'rounded-rect': 'Rounded Rect', square: 'Square',
  circle: 'Circle', ellipse: 'Ellipse', diamond: 'Diamond',
  triangle: 'Triangle', parallelogram: 'Parallelogram', trapezoid: 'Trapezoid',
  hexagon: 'Hexagon', cylinder: 'Cylinder', arrow: 'Arrow',
  line: 'Line', cloud: 'Cloud',
};

export function renderShapePath(type: ShapeType): React.ReactElement {
  switch (type) {
    case 'rect':
    case 'square':
      return <rect x="1" y="1" width="98" height="98" />;
    case 'rounded-rect':
      return <rect x="1" y="1" width="98" height="98" rx="12" ry="12" />;
    case 'circle':
    case 'ellipse':
      return <ellipse cx="50" cy="50" rx="49" ry="49" />;
    case 'diamond':
      return <polygon points="50,1 99,50 50,99 1,50" />;
    case 'triangle':
      return <polygon points="50,1 99,99 1,99" />;
    case 'parallelogram':
      return <polygon points="25,1 99,1 75,99 1,99" />;
    case 'trapezoid':
      return <polygon points="20,1 80,1 99,99 1,99" />;
    case 'hexagon':
      return <polygon points="50,1 99,26 99,74 50,99 1,74 1,26" />;
    case 'cylinder':
      return (
        <>
          <rect x="1" y="18" width="98" height="64" />
          <ellipse cx="50" cy="18" rx="49" ry="17" />
          <ellipse cx="50" cy="82" rx="49" ry="17" />
        </>
      );
    case 'arrow':
      return <polygon points="1,30 65,30 65,5 99,50 65,95 65,70 1,70" />;
    case 'line':
      return <line x1="1" y1="1" x2="99" y2="99" />;
    case 'cloud':
      return (
        <path d="M20,75 C5,75 5,58 15,55 C12,42 22,35 33,38 C38,25 52,22 60,32 C68,22 82,25 83,38 C93,40 96,58 82,60 C88,72 80,80 70,78 C65,85 52,87 48,78 C38,85 18,82 20,75 Z" />
      );
  }
}
```

- [ ] **Step 2: Create BackgroundNode**

Create `src/app/displays/[slug]/canvas/nodes/BackgroundNode.tsx`:

```tsx
'use client';
import { type NodeProps } from '@xyflow/react';

export interface BackgroundNodeData {
  svgContent: string | null;
  layerId: string | null;
  diagramWidth: number;
  diagramHeight: number;
  [key: string]: unknown;
}

export function BackgroundNode({ data }: NodeProps) {
  const { svgContent, layerId, diagramWidth, diagramHeight } = data as BackgroundNodeData;
  return (
    <div
      style={{ width: diagramWidth, height: diagramHeight, userSelect: 'none', pointerEvents: 'none' }}
    >
      {svgContent ? (
        <div
          className="absolute inset-0"
          // SVG is already sanitized at upload and re-sanitized at serve time
          dangerouslySetInnerHTML={{ __html: svgContent }}
        />
      ) : layerId ? (
        <img
          src={`/api/uploads/${layerId}`}
          alt="diagram background"
          className="absolute inset-0 w-full h-full object-contain"
          draggable={false}
        />
      ) : (
        <div className="flex h-full items-center justify-center text-gray-400 text-sm">
          No diagram uploaded
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 3: Commit**

```bash
git add src/lib/canvas/shape-paths.ts src/app/displays/[slug]/canvas/nodes/BackgroundNode.tsx
git commit -m "feat: add shape SVG path definitions and BackgroundNode"
```

---

## Task 7: ShapeNode with resize handles and connection handles

**Files:**
- Create: `src/app/displays/[slug]/canvas/nodes/ShapeNode.tsx`

- [ ] **Step 1: Create ShapeNode**

Create `src/app/displays/[slug]/canvas/nodes/ShapeNode.tsx`:

```tsx
'use client';
import { Handle, Position, NodeResizer, type NodeProps } from '@xyflow/react';
import { renderShapePath, type ShapeType } from '@/lib/canvas/shape-paths';
import type { ElementNodeData } from '@/lib/canvas/db-to-flow';

export function ShapeNode({ data, selected }: NodeProps) {
  const { label, style, shapeType } = data as ElementNodeData;
  const fill = (style.fill as string) ?? 'transparent';
  const stroke = (style.stroke as string) ?? '#374151';
  const strokeWidth = (style.strokeWidth as number) ?? 1.5;
  const opacity = (style.opacity as number) ?? 1;
  const fontSize = (style.fontSize as number) ?? 12;

  return (
    <>
      <NodeResizer
        isVisible={selected}
        minWidth={20}
        minHeight={20}
        handleStyle={{ width: 8, height: 8, borderRadius: 2, background: '#3B82F6', border: '1px solid #fff' }}
        lineStyle={{ borderColor: '#3B82F6' }}
      />

      {/* Connection handles — 4 anchor points, visible on hover via CSS */}
      <Handle type="source" position={Position.Top} id="top" style={{ background: '#3B82F6' }} />
      <Handle type="source" position={Position.Right} id="right" style={{ background: '#3B82F6' }} />
      <Handle type="source" position={Position.Bottom} id="bottom" style={{ background: '#3B82F6' }} />
      <Handle type="source" position={Position.Left} id="left" style={{ background: '#3B82F6' }} />

      {/* Shape SVG */}
      <svg
        width="100%"
        height="100%"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        style={{ display: 'block', opacity }}
      >
        <g fill={fill} stroke={stroke} strokeWidth={strokeWidth}>
          {renderShapePath(shapeType as ShapeType)}
        </g>
        {label && (
          <text
            x="50"
            y="50"
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={fontSize}
            fill={stroke}
            style={{ userSelect: 'none', pointerEvents: 'none' }}
          >
            {label}
          </text>
        )}
      </svg>
    </>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add src/app/displays/[slug]/canvas/nodes/ShapeNode.tsx
git commit -m "feat: add ShapeNode with SVG rendering, NodeResizer, and connection handles"
```

---

## Task 8: DiagramCanvas (view mode) + update DisplayViewer

**Files:**
- Create: `src/app/displays/[slug]/canvas/DiagramCanvas.tsx`
- Modify: `src/app/displays/[slug]/DisplayViewer.tsx`

- [ ] **Step 1: Create DiagramCanvas (view mode only)**

Create `src/app/displays/[slug]/canvas/DiagramCanvas.tsx`:

```tsx
'use client';
import { useCallback, useEffect, useState } from 'react';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  ConnectionMode,
  useNodesState,
  useEdgesState,
  type Node,
  type Edge,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { BackgroundNode, type BackgroundNodeData } from './nodes/BackgroundNode';
import { ShapeNode } from './nodes/ShapeNode';
import { dbElementToNode, dbConnectorToEdge } from '@/lib/canvas/db-to-flow';

const nodeTypes = { background: BackgroundNode, shape: ShapeNode };

const BACKGROUND_NODE_ID = '__background__';

interface DiagramCanvasProps {
  displayId: string;
  displayName: string;
  diagramWidth: number;
  diagramHeight: number;
  svgContent: string | null;
  baseLayerId: string | null;
  userRole: string;
  editMode: boolean;
  onToggleEdit: () => void;
}

function DiagramCanvasInner({
  displayId,
  displayName,
  diagramWidth,
  diagramHeight,
  svgContent,
  baseLayerId,
  userRole,
  editMode,
  onToggleEdit,
}: DiagramCanvasProps) {
  const isDesigner = userRole === 'designer' || userRole === 'admin';
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  // Build background node
  const backgroundNode: Node<BackgroundNodeData> = {
    id: BACKGROUND_NODE_ID,
    type: 'background',
    position: { x: 0, y: 0 },
    data: { svgContent, layerId: baseLayerId, diagramWidth, diagramHeight },
    zIndex: 0,
    draggable: false,
    selectable: false,
    deletable: false,
  };

  // Load elements from API
  useEffect(() => {
    fetch(`/api/displays/${displayId}/elements`)
      .then((r) => r.json())
      .then(({ elements, connectors }) => {
        const shapeNodes = elements.map((el: any) =>
          dbElementToNode(el, diagramWidth, diagramHeight),
        );
        setNodes([backgroundNode, ...shapeNodes]);
        setEdges(connectors.map((c: any) => dbConnectorToEdge(c)));
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayId]);

  return (
    <div className="flex h-full flex-col">
      {/* Toolbar */}
      <div className="flex shrink-0 items-center gap-2 border-b bg-white px-3 py-2">
        <span className="font-medium text-sm">{displayName}</span>
        <div className="ml-auto flex items-center gap-2">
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

      {/* Canvas */}
      <div className="relative flex-1">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          nodeTypes={nodeTypes}
          connectionMode={ConnectionMode.Loose}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={false}
          fitView
          fitViewOptions={{ padding: 0.05 }}
          minZoom={0.05}
          maxZoom={20}
        >
          <Background />
        </ReactFlow>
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

- [ ] **Step 2: Update DisplayViewer to use DiagramCanvas**

Replace the full contents of `src/app/displays/[slug]/DisplayViewer.tsx`:

```tsx
'use client';
import { useEffect, useState } from 'react';
import { DiagramCanvas } from './canvas/DiagramCanvas';

interface Layer {
  id: string;
  diagramFormat: string;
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

  useEffect(() => {
    fetch(`/api/displays/${slug}`)
      .then(async (res) => {
        if (res.status === 404) { setError('Display not found'); return; }
        if (!res.ok) { setError('Failed to load display'); return; }
        const data: DisplayData = await res.json();
        setDisplay(data);

        const svgLayer = data.layers.find((l) => l.diagramFormat === 'svg');
        if (svgLayer) {
          const svgRes = await fetch(`/api/uploads/${svgLayer.id}`);
          if (svgRes.ok) setSvgContent(await svgRes.text());
        }
      })
      .catch(() => setError('Network error'));
  }, [slug]);

  if (error) {
    return <div className="flex h-full items-center justify-center text-red-600 text-sm">{error}</div>;
  }

  if (!display) {
    return <div className="flex h-full items-center justify-center text-gray-400 text-sm">Loading…</div>;
  }

  const baseLayer = display.layers[0] ?? null;
  const canvasW = display.diagramWidth ?? 1200;
  const canvasH = display.diagramHeight ?? 900;

  if (!baseLayer) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-gray-500 text-sm">
        <p>No diagram uploaded yet.</p>
        {(userRole === 'designer' || userRole === 'admin') && (
          <UploadArea displayId={display.id} onUploaded={() => window.location.reload()} />
        )}
      </div>
    );
  }

  return (
    <DiagramCanvas
      displayId={display.id}
      displayName={display.name}
      diagramWidth={canvasW}
      diagramHeight={canvasH}
      svgContent={svgContent}
      baseLayerId={baseLayer.id}
      userRole={userRole}
      editMode={editMode}
      onToggleEdit={() => setEditMode((e) => !e)}
    />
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
      {uploading ? 'Uploading…' : 'Click to upload a diagram (SVG, PNG, JPEG — max 20 MB)'}
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </label>
  );
}
```

- [ ] **Step 3: Verify the dev server starts and the canvas renders**

```bash
npm run dev
```

Open a display page in the browser. The diagram should render via React Flow. Pan and zoom should work. No console errors.

- [ ] **Step 4: Commit**

```bash
git add src/app/displays/[slug]/canvas/DiagramCanvas.tsx src/app/displays/[slug]/DisplayViewer.tsx
git commit -m "feat: replace react-zoom-pan-pinch with React Flow DiagramCanvas (view mode)"
```

---

## Task 9: useCanvasSave hook

**Files:**
- Create: `src/app/displays/[slug]/canvas/useCanvasSave.ts`

- [ ] **Step 1: Create the hook**

Create `src/app/displays/[slug]/canvas/useCanvasSave.ts`:

```ts
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Node, Edge } from '@xyflow/react';
import { nodeToDbElement, edgeToDbConnector } from '@/lib/canvas/flow-to-db';
import type { ElementNodeData } from '@/lib/canvas/db-to-flow';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

const BACKGROUND_NODE_ID = '__background__';
const DEBOUNCE_MS = 1000;

export function useCanvasSave(
  displayId: string,
  diagramWidth: number,
  diagramHeight: number,
) {
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const save = useCallback(
    async (nodes: Node[], edges: Edge[]) => {
      const shapeNodes = nodes.filter((n) => n.id !== BACKGROUND_NODE_ID);
      const elements = shapeNodes.map((n) =>
        nodeToDbElement(n as Node<ElementNodeData>, diagramWidth, diagramHeight),
      );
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
    [displayId, diagramWidth, diagramHeight],
  );

  const scheduleSave = useCallback(
    (nodes: Node[], edges: Edge[]) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => save(nodes, edges), DEBOUNCE_MS);
    },
    [save],
  );

  // Flush on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return { saveStatus, scheduleSave };
}
```

- [ ] **Step 2: Commit**

```bash
git add src/app/displays/[slug]/canvas/useCanvasSave.ts
git commit -m "feat: add useCanvasSave hook with 1s debounce auto-save"
```

---

## Task 10: EditorToolbar

**Files:**
- Create: `src/app/displays/[slug]/canvas/EditorToolbar.tsx`

- [ ] **Step 1: Create EditorToolbar**

Create `src/app/displays/[slug]/canvas/EditorToolbar.tsx`:

```tsx
'use client';
import { useEffect, useState } from 'react';
import { SHAPE_TYPES, SHAPE_LABELS, type ShapeType } from '@/lib/canvas/shape-paths';
import type { SaveStatus } from './useCanvasSave';

export type ActiveTool = 'select' | 'connector' | 'delete' | ShapeType;

interface EditorToolbarProps {
  activeTool: ActiveTool;
  onToolChange: (tool: ActiveTool) => void;
  saveStatus: SaveStatus;
}

export function EditorToolbar({ activeTool, onToolChange, saveStatus }: EditorToolbarProps) {
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Keyboard shortcuts
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'v' || e.key === 'V') onToolChange('select');
      if (e.key === 'l' || e.key === 'L') onToolChange('connector');
      if (e.key === 'd' || e.key === 'D') onToolChange('delete');
      if (e.key === 's' || e.key === 'S') setPaletteOpen((o) => !o);
      if (e.key === 'Escape') { onToolChange('select'); setPaletteOpen(false); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onToolChange]);

  const isShape = SHAPE_TYPES.includes(activeTool as ShapeType);

  const saveLabel: Record<SaveStatus, string> = {
    idle: '', saving: 'Saving…', saved: 'Saved', error: 'Error — click to retry',
  };

  return (
    <div className="absolute left-3 top-1/2 z-50 -translate-y-1/2 flex flex-col gap-1">
      {/* Select */}
      <ToolButton
        label="Select"
        shortcut="V"
        active={activeTool === 'select'}
        onClick={() => { onToolChange('select'); setPaletteOpen(false); }}
      >
        ↖
      </ToolButton>

      {/* Shapes */}
      <div className="relative">
        <ToolButton
          label="Shapes"
          shortcut="S"
          active={isShape || paletteOpen}
          onClick={() => setPaletteOpen((o) => !o)}
        >
          ⬜
        </ToolButton>
        {paletteOpen && (
          <div className="absolute left-12 top-0 z-50 w-64 rounded-lg border bg-white shadow-lg p-2">
            <div className="grid grid-cols-4 gap-1">
              {SHAPE_TYPES.map((type) => (
                <button
                  key={type}
                  onClick={() => { onToolChange(type); setPaletteOpen(false); }}
                  className={`rounded px-1 py-1.5 text-xs text-center transition-colors hover:bg-blue-50 ${
                    activeTool === type ? 'bg-blue-100 text-blue-700' : 'text-gray-700'
                  }`}
                >
                  {SHAPE_LABELS[type]}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Connector */}
      <ToolButton
        label="Connector"
        shortcut="L"
        active={activeTool === 'connector'}
        onClick={() => { onToolChange('connector'); setPaletteOpen(false); }}
      >
        —
      </ToolButton>

      {/* Delete */}
      <ToolButton
        label="Delete"
        shortcut="D"
        active={activeTool === 'delete'}
        onClick={() => { onToolChange('delete'); setPaletteOpen(false); }}
      >
        🗑
      </ToolButton>

      {/* Save status */}
      {saveLabel[saveStatus] && (
        <span className="mt-1 text-center text-xs text-gray-500 whitespace-nowrap">
          {saveLabel[saveStatus]}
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
git commit -m "feat: add EditorToolbar with Select/Shapes/Connector/Delete tools"
```

---

## Task 11: PropertyPanel

**Files:**
- Create: `src/app/displays/[slug]/canvas/PropertyPanel.tsx`

- [ ] **Step 1: Create PropertyPanel**

Create `src/app/displays/[slug]/canvas/PropertyPanel.tsx`:

```tsx
'use client';
import { type Node, type Edge, useReactFlow } from '@xyflow/react';
import type { ElementNodeData } from '@/lib/canvas/db-to-flow';

interface PropertyPanelProps {
  selectedNode: Node<ElementNodeData> | null;
  selectedEdge: Edge | null;
}

export function PropertyPanel({ selectedNode, selectedEdge }: PropertyPanelProps) {
  const { setNodes, setEdges } = useReactFlow();

  if (!selectedNode && !selectedEdge) return null;

  function updateNodeStyle(key: string, value: unknown) {
    if (!selectedNode) return;
    setNodes((nodes) =>
      nodes.map((n) =>
        n.id === selectedNode.id
          ? { ...n, data: { ...n.data, style: { ...(n.data as ElementNodeData).style, [key]: value } } }
          : n,
      ),
    );
  }

  function updateNodeData(key: keyof ElementNodeData, value: unknown) {
    if (!selectedNode) return;
    setNodes((nodes) =>
      nodes.map((n) =>
        n.id === selectedNode.id ? { ...n, data: { ...n.data, [key]: value } } : n,
      ),
    );
  }

  function updateNodeZIndex(zIndex: number) {
    if (!selectedNode) return;
    setNodes((nodes) =>
      nodes.map((n) => (n.id === selectedNode.id ? { ...n, zIndex } : n)),
    );
  }

  function bringToFront() {
    if (!selectedNode) return;
    setNodes((nodes) => {
      const max = Math.max(...nodes.map((n) => n.zIndex ?? 1));
      return nodes.map((n) =>
        n.id === selectedNode.id ? { ...n, zIndex: max + 1 } : n,
      );
    });
  }

  function sendToBack() {
    if (!selectedNode) return;
    setNodes((nodes) => {
      const min = Math.min(...nodes.filter((n) => n.id !== '__background__').map((n) => n.zIndex ?? 1));
      return nodes.map((n) =>
        n.id === selectedNode.id ? { ...n, zIndex: Math.max(1, min - 1) } : n,
      );
    });
  }

  function updateEdgeStyle(key: string, value: unknown) {
    if (!selectedEdge) return;
    setEdges((edges) =>
      edges.map((e) =>
        e.id === selectedEdge.id
          ? { ...e, data: { ...e.data, style: { ...((e.data as any)?.style ?? {}), [key]: value } } }
          : e,
      ),
    );
  }

  function updateEdgeLabel(label: string) {
    if (!selectedEdge) return;
    setEdges((edges) =>
      edges.map((e) => (e.id === selectedEdge.id ? { ...e, label } : e)),
    );
  }

  const nodeStyle = selectedNode ? ((selectedNode.data as ElementNodeData).style ?? {}) : {};
  const edgeStyle = selectedEdge ? (((selectedEdge.data as any)?.style) ?? {}) : {};

  return (
    <div className="absolute right-3 top-3 z-50 w-56 rounded-lg border bg-white shadow-lg p-3 text-xs space-y-3">
      <h3 className="font-semibold text-gray-700 text-sm">
        {selectedNode ? 'Shape' : 'Connector'}
      </h3>

      {selectedNode && (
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
                value={(nodeStyle.fill as string) ?? '#ffffff'}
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

      {selectedEdge && (
        <>
          <Field label="Label">
            <input
              type="text"
              value={typeof selectedEdge.label === 'string' ? selectedEdge.label : ''}
              onChange={(e) => updateEdgeLabel(e.target.value)}
              className="w-full rounded border border-gray-200 px-2 py-1 text-xs"
            />
          </Field>

          <Field label="Stroke">
            <input
              type="color"
              value={(edgeStyle.stroke as string) ?? '#374151'}
              onChange={(e) => updateEdgeStyle('stroke', e.target.value)}
              className="w-7 h-7 cursor-pointer rounded border border-gray-200"
            />
          </Field>

          <Field label="Stroke width">
            <input
              type="number"
              min={0.5} max={10} step={0.5}
              value={(edgeStyle.strokeWidth as number) ?? 1.5}
              onChange={(e) => updateEdgeStyle('strokeWidth', Number(e.target.value))}
              className="w-16 rounded border border-gray-200 px-2 py-1 text-xs"
            />
          </Field>

          <Field label="Dashed">
            <input
              type="checkbox"
              checked={(edgeStyle.dashed as boolean) ?? false}
              onChange={(e) => updateEdgeStyle('dashed', e.target.checked)}
              className="rounded"
            />
          </Field>
        </>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-0.5">
      <label className="text-gray-500">{label}</label>
      {children}
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add src/app/displays/[slug]/canvas/PropertyPanel.tsx
git commit -m "feat: add PropertyPanel for shape and connector style editing"
```

---

## Task 12: Wire up full edit mode in DiagramCanvas

**Files:**
- Modify: `src/app/displays/[slug]/canvas/DiagramCanvas.tsx`

This task adds shape placement (click-drag), connector creation, delete-on-click, and wires up `EditorToolbar`, `PropertyPanel`, and `useCanvasSave` into `DiagramCanvasInner`.

- [ ] **Step 1: Replace DiagramCanvasInner with the full edit-mode implementation**

Replace the full contents of `src/app/displays/[slug]/canvas/DiagramCanvas.tsx`:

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
import { EditorToolbar, type ActiveTool } from './EditorToolbar';
import { PropertyPanel } from './PropertyPanel';
import { useCanvasSave } from './useCanvasSave';
import { dbElementToNode, dbConnectorToEdge, type ElementNodeData } from '@/lib/canvas/db-to-flow';
import { SHAPE_TYPES, type ShapeType } from '@/lib/canvas/shape-paths';

const nodeTypes = { background: BackgroundNode, shape: ShapeNode };
const BACKGROUND_NODE_ID = '__background__';

interface DiagramCanvasProps {
  displayId: string;
  displayName: string;
  diagramWidth: number;
  diagramHeight: number;
  svgContent: string | null;
  baseLayerId: string | null;
  userRole: string;
  editMode: boolean;
  onToggleEdit: () => void;
}

function DiagramCanvasInner({
  displayId,
  displayName,
  diagramWidth,
  diagramHeight,
  svgContent,
  baseLayerId,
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

  // Drawing state for shape placement
  const drawingRef = useRef<{
    isDrawing: boolean;
    startX: number;
    startY: number;
    shapeType: ShapeType;
    ghostId: string;
  } | null>(null);

  const { screenToFlowPosition } = useReactFlow();
  const { saveStatus, scheduleSave } = useCanvasSave(displayId, diagramWidth, diagramHeight);
  const hasLoadedRef = useRef(false);

  const backgroundNode: Node<BackgroundNodeData> = {
    id: BACKGROUND_NODE_ID,
    type: 'background',
    position: { x: 0, y: 0 },
    data: { svgContent, layerId: baseLayerId, diagramWidth, diagramHeight },
    zIndex: 0,
    draggable: false,
    selectable: false,
    deletable: false,
  };

  // Load elements on mount
  useEffect(() => {
    fetch(`/api/displays/${displayId}/elements`)
      .then((r) => r.json())
      .then(({ elements, connectors }) => {
        const shapeNodes = elements.map((el: any) =>
          dbElementToNode(el, diagramWidth, diagramHeight),
        );
        setNodes([backgroundNode, ...shapeNodes]);
        setEdges(connectors.map((c: any) => dbConnectorToEdge(c)));
        hasLoadedRef.current = true;
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayId]);

  // Auto-save on any nodes/edges change after initial load (debounced)
  useEffect(() => {
    if (!editMode || !hasLoadedRef.current) return;
    scheduleSave(nodes, edges);
  // scheduleSave is stable (useCallback); nodes/edges are the triggers
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, edges, editMode]);

  // Connect two nodes
  const onConnect = useCallback(
    (connection: Connection) => {
      setEdges((es) => addEdge({ ...connection, id: uuid() }, es));
    },
    [setEdges],
  );

  // Node click — select or delete depending on active tool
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

  // Edge click — select or delete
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

  // Keyboard delete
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

  // Shape placement — mousedown on pane starts a draw
  const onPaneMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (!editMode || !SHAPE_TYPES.includes(activeTool as ShapeType)) return;
      const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      const ghostId = uuid();
      drawingRef.current = {
        isDrawing: true,
        startX: pos.x,
        startY: pos.y,
        shapeType: activeTool as ShapeType,
        ghostId,
      };
      // Add ghost node
      const ghostNode: Node<ElementNodeData> = {
        id: ghostId,
        type: 'shape',
        position: { x: pos.x, y: pos.y },
        data: { label: null, style: { fill: '#dbeafe', stroke: '#3B82F6', opacity: 0.7 }, shapeType: activeTool as ShapeType },
        zIndex: 99,
        style: { width: 0, height: 0 },
        draggable: false,
        selectable: false,
      };
      setNodes((ns) => [...ns, ghostNode]);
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
      setNodes((ns) =>
        ns.map((n) =>
          n.id === ghostId
            ? { ...n, position: { x, y }, style: { ...n.style, width: w, height: h } }
            : n,
        ),
      );
    },
    [screenToFlowPosition, setNodes],
  );

  const onPaneMouseUp = useCallback(
    (e: React.MouseEvent) => {
      if (!drawingRef.current?.isDrawing) return;
      const { startX, startY, shapeType, ghostId } = drawingRef.current;
      drawingRef.current = null;

      const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      const x = Math.min(startX, pos.x);
      const y = Math.min(startY, pos.y);
      const w = Math.abs(pos.x - startX);
      const h = Math.abs(pos.y - startY);

      // Minimum size — discard tiny accidental draws
      if (w < 10 || h < 10) {
        setNodes((ns) => {
          const next = ns.filter((n) => n.id !== ghostId);
          return next;
        });
        return;
      }

      const finalId = uuid();
      setNodes((ns) =>
        ns.filter((n) => n.id !== ghostId).concat({
          id: finalId,
          type: 'shape',
          position: { x, y },
          data: {
            label: null,
            style: { fill: 'transparent', stroke: '#374151', strokeWidth: 1.5, opacity: 1, fontSize: 12 },
            shapeType,
          },
          zIndex: 1,
          style: { width: w, height: h },
        } as Node<ElementNodeData>),
      );
      setActiveTool('select');
    },
    [screenToFlowPosition, setNodes],
  );

  const canvasStyle: React.CSSProperties =
    editMode && SHAPE_TYPES.includes(activeTool as ShapeType)
      ? { cursor: 'crosshair' }
      : activeTool === 'delete'
      ? { cursor: 'not-allowed' }
      : {};

  return (
    <div className="flex h-full flex-col">
      {/* Top toolbar */}
      <div className="flex shrink-0 items-center gap-2 border-b bg-white px-3 py-2">
        <span className="font-medium text-sm">{displayName}</span>
        <div className="ml-auto flex items-center gap-2">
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

      {/* Canvas */}
      <div className="relative flex-1" style={canvasStyle}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onNodeClick={onNodeClick}
          onEdgeClick={onEdgeClick}
          onPaneClick={() => { setSelectedNode(null); setSelectedEdge(null); }}
          onPaneMouseDown={onPaneMouseDown}
          onPaneMouseMove={onPaneMouseMove}
          onPaneMouseUp={onPaneMouseUp}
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

        {editMode && (
          <>
            <EditorToolbar
              activeTool={activeTool}
              onToolChange={setActiveTool}
              saveStatus={saveStatus}
            />
            <PropertyPanel
              selectedNode={selectedNode}
              selectedEdge={selectedEdge}
            />
          </>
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

- [ ] **Step 2: Install uuid package (needed for node ID generation)**

```bash
npm install uuid
npm install --save-dev @types/uuid
```

- [ ] **Step 3: Verify the full editor works in the browser**

```bash
npm run dev
```

Open a display with an uploaded diagram. Click Edit:
- Left toolbar should appear with Select/Shapes/Connector/Delete
- Select Rect from Shapes palette — cursor becomes crosshair
- Click-drag on canvas → rectangle appears
- Click rectangle → NodeResizer handles appear, PropertyPanel appears on right
- Change fill color → shape updates
- Select Connector tool → drag from one shape's handle to another → connector line appears
- Press Backspace with a shape selected → shape is deleted
- Wait 1 second after any change → "Saved" appears in toolbar

- [ ] **Step 4: Commit**

```bash
git add src/app/displays/[slug]/canvas/DiagramCanvas.tsx
git commit -m "feat: wire up full edit mode — shape placement, connector, delete, property panel, auto-save"
```
