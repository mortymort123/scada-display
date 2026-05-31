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
  thresholds: z.array(z.object({
    min: z.number(),
    max: z.number().nullable(),
    color: z.string(),
  })).optional(),
});

async function getTagsWithBindings(displayId: string) {
  const db = getDb();
  const rows = await db.select().from(tags).where(eq(tags.displayId, displayId));
  if (!rows.length) return [];
  const tagIds = rows.map((r) => r.id);
  const bindings = await db.select().from(tagBindings).where(inArray(tagBindings.tagId, tagIds));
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
  const result = await getTagsWithBindings(id);
  return Response.json(result);
}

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

  const parsed = CreateBody.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: 'invalid_input', issues: parsed.error.flatten() }, { status: 400 });
  }

  const db = getDb();
  const [tag] = await db
    .insert(tags)
    .values({
      displayId,
      label: parsed.data.label,
      x: parsed.data.x,
      y: parsed.data.y,
      thresholds: parsed.data.thresholds ?? [],
    })
    .returning();

  return Response.json({ ...tag, binding: null }, { status: 201 });
}

const UnitConfigSchema = z.object({
  category: z.string().min(1),
  detail: z.string().min(1),
  decimals: z.number().int().min(0).max(6).optional(),
  prefix: z.string().max(20).optional(),
  suffix: z.string().max(20).optional(),
}).nullable();

const identifier = z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_.]*$/).min(1).max(128);

const QueryBuilderSchema = z.object({
  table: identifier,
  valueColumn: identifier,
  timeColumn: identifier,
  filterColumn: identifier,
  filterValue: z.string().min(1).max(500),
});

const TagUpsertSchema = z.object({
  id: z.string().uuid(),
  label: z.string().min(1).max(255),
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  thresholds: z.array(z.object({
    min: z.number(),
    max: z.number().nullable(),
    color: z.string(),
  })),
  binding: z.object({
    dataSourceId: z.string().uuid(),
    queryMode: z.enum(['builder', 'raw']),
    queryBuilder: QueryBuilderSchema.nullable().optional(),
    queryText: z.string().min(1).nullable().optional(),
    transform: z.object({ expression: z.string().min(1) }).nullable(),
    unitConfig: UnitConfigSchema.optional(),
    enumMap: z.record(z.string(), z.string()).nullable().optional(),
    maxAgeMinutes: z.number().int().min(0).nullable().optional(),
  }).nullable(),
});

const PutTagsBody = z.object({
  tags: z.array(TagUpsertSchema).max(500),
});

export async function PUT(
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

  const parsed = PutTagsBody.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: 'invalid_input', issues: parsed.error.flatten() }, { status: 400 });
  }

  // Raw mode bindings require admin role
  const hasRawBindings = parsed.data.tags?.some(
    (t) => t.binding?.queryMode === 'raw'
  );
  if (hasRawBindings && !hasRole(session.user.role, 'admin')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.delete(tags).where(eq(tags.displayId, displayId));

    if (parsed.data.tags.length > 0) {
      await tx.insert(tags).values(
        parsed.data.tags.map((t) => ({
          id: t.id,
          displayId,
          label: t.label,
          x: t.x,
          y: t.y,
          thresholds: t.thresholds,
        })),
      );

      const tagsWithBinding = parsed.data.tags.filter((t) => t.binding !== null);
      if (tagsWithBinding.length > 0) {
        await tx.insert(tagBindings).values(
          tagsWithBinding.map((t) => ({
            tagId: t.id,
            dataSourceId: t.binding!.dataSourceId,
            queryMode: t.binding!.queryMode,
            queryBuilder: t.binding!.queryBuilder ?? null,
            queryText: t.binding!.queryText ?? null,
            transform: t.binding!.transform,
            unitConfig: t.binding!.unitConfig ?? null,
            enumMap: t.binding!.enumMap ?? null,
            maxAgeMinutes: t.binding!.maxAgeMinutes ?? null,
          })),
        );
      }
    }
  });

  return Response.json({ ok: true });
}
