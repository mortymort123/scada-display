// DEPRECATED: Use GET /api/displays/:id/uploads/:uploadId instead. Left in place for existing data.
import path from 'path';
import { readFile } from 'fs/promises';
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
    fileBytes = await readFile(filePath);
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
