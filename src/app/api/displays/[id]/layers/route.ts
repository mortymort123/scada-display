// DEPRECATED: display_layers are no longer created by the UI. Left in place for existing data.
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { access as fsAccess } from 'fs/promises';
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
    await fsAccess(filePath);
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
