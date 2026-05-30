import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { tags, tagBindings } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';

const identifier = z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_.]*$/).min(1).max(128);

const BindingBody = z.object({
  dataSourceId: z.string().uuid(),
  queryBuilder: z.object({
    table: identifier,
    valueColumn: identifier,
    timeColumn: identifier,
    filterColumn: identifier,
    filterValue: z.string().min(1).max(500),
  }),
  pollInterval: z.number().int().min(1).default(5),
  transform: z.object({ expression: z.string().min(1) }).nullable().optional(),
  unitConfig: z.object({
    category: z.string().min(1),
    detail: z.string().min(1),
    decimals: z.number().int().min(0).max(6).optional(),
    prefix: z.string().max(20).optional(),
    suffix: z.string().max(20).optional(),
  }).nullable().optional(),
  enumMap: z.record(z.string(), z.string()).nullable().optional(),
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

  const { id: tagId } = await ctx.params;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ error: 'invalid_json' }, { status: 400 });
  }

  const parsed = BindingBody.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: 'invalid_input', issues: parsed.error.flatten() }, { status: 400 });
  }

  const db = getDb();

  // Verify the tag exists before upserting the binding
  const [tagRow] = await db.select({ id: tags.id }).from(tags).where(eq(tags.id, tagId)).limit(1);
  if (!tagRow) return Response.json({ error: 'not_found' }, { status: 404 });

  // Atomic upsert — no race condition between read and write
  const [result] = await db
    .insert(tagBindings)
    .values({
      tagId,
      dataSourceId: parsed.data.dataSourceId,
      queryBuilder: parsed.data.queryBuilder,
      pollInterval: parsed.data.pollInterval,
      transform: parsed.data.transform ?? null,
      unitConfig: parsed.data.unitConfig ?? null,
      enumMap: parsed.data.enumMap ?? null,
    })
    .onConflictDoUpdate({
      target: tagBindings.tagId,
      set: {
        dataSourceId: parsed.data.dataSourceId,
        queryBuilder: parsed.data.queryBuilder,
        pollInterval: parsed.data.pollInterval,
        transform: parsed.data.transform ?? null,
        unitConfig: parsed.data.unitConfig ?? null,
        enumMap: parsed.data.enumMap ?? null,
      },
    })
    .returning();

  return Response.json(result);
}
