import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { tagBindings } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';

const BindingBody = z.object({
  dataSourceId: z.string().uuid(),
  queryBuilder: z.object({
    table: z.string().min(1),
    valueColumn: z.string().min(1),
    timeColumn: z.string().min(1),
    filterColumn: z.string().min(1),
    filterValue: z.string().min(1),
  }),
  pollInterval: z.number().int().min(1).default(5),
  transform: z.object({ expression: z.string().min(1) }).nullable().optional(),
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

  // Check if binding exists
  const [existing] = await db
    .select()
    .from(tagBindings)
    .where(eq(tagBindings.tagId, tagId))
    .limit(1);

  if (existing) {
    // Update existing binding
    const [updated] = await db
      .update(tagBindings)
      .set({
        dataSourceId: parsed.data.dataSourceId,
        queryBuilder: parsed.data.queryBuilder,
        pollInterval: parsed.data.pollInterval,
        transform: parsed.data.transform ?? null,
      })
      .where(eq(tagBindings.tagId, tagId))
      .returning();
    return Response.json(updated);
  } else {
    // Insert new binding
    const [inserted] = await db
      .insert(tagBindings)
      .values({
        tagId,
        dataSourceId: parsed.data.dataSourceId,
        queryBuilder: parsed.data.queryBuilder,
        pollInterval: parsed.data.pollInterval,
        transform: parsed.data.transform ?? null,
      })
      .returning();
    return Response.json(inserted);
  }
}
