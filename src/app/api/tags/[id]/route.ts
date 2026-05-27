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
  unit: z.string().max(50).optional(),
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

  if (Object.keys(parsed.data).length === 0) {
    return Response.json({ error: 'no_fields' }, { status: 400 });
  }

  const db = getDb();
  const [updated] = await db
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
  if (!hasRole(session.user.role, 'designer')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  const { id } = await ctx.params;
  const db = getDb();
  const [deleted] = await db
    .delete(tags)
    .where(eq(tags.id, id))
    .returning({ id: tags.id });

  if (!deleted) return Response.json({ error: 'not_found' }, { status: 404 });
  return new Response(null, { status: 204 });
}
