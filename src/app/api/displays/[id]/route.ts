import { z } from 'zod';
import { eq, inArray } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { displays, displayLayers, tags, tagBindings } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const UpdateBody = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().optional(),
  displayGroup: z.string().max(255).optional(),
  sortOrder: z.number().int().optional(),
  slug: z.string().regex(/^[a-z0-9-]+$/).optional(),
  canvasWidth: z.number().int().min(100).max(10000).optional(),
  canvasHeight: z.number().int().min(100).max(10000).optional(),
  refreshInterval: z.number().int().min(1).max(3600).optional(),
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

  const tagRows = await db.select().from(tags).where(eq(tags.displayId, display.id));
  const bindingRows = tagRows.length
    ? await db.select().from(tagBindings).where(inArray(tagBindings.tagId, tagRows.map((t) => t.id)))
    : [];
  const bindingMap = new Map(bindingRows.map((b) => [b.tagId, b]));
  const tagsWithBindings = tagRows.map((t) => ({ ...t, binding: bindingMap.get(t.id) ?? null }));

  return Response.json({ ...display, layers, tags: tagsWithBindings });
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
    const { canvasWidth, canvasHeight, refreshInterval, ...rest } = parsed.data;
    const updatePayload = {
      ...rest,
      ...(canvasWidth !== undefined && { diagramWidth: canvasWidth }),
      ...(canvasHeight !== undefined && { diagramHeight: canvasHeight }),
      ...(refreshInterval !== undefined && { refreshInterval }),
      updatedBy: session.user.id,
      updatedAt: new Date(),
    };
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
