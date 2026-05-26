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
        diagramWidth: 1920,
        diagramHeight: 1080,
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
