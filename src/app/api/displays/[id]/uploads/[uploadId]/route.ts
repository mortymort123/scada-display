import { readFile, unlink } from 'fs/promises';
import { and, eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/rbac';
import { getDb } from '@/lib/db/client';
import { displayUploads } from '@/lib/db/schema';
import { sanitizeSvg } from '@/lib/svg-sanitize';
import { fileIdToPath } from '@/lib/upload-paths';

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string; uploadId: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });

  const { id: displayId, uploadId } = await ctx.params;
  const db = getDb();

  const [record] = await db
    .select()
    .from(displayUploads)
    .where(and(eq(displayUploads.id, uploadId), eq(displayUploads.displayId, displayId)))
    .limit(1);

  if (!record) return Response.json({ error: 'not_found' }, { status: 404 });

  const filePath = fileIdToPath(record.fileId, record.format as 'svg' | 'png' | 'jpeg');
  let fileBytes: Buffer;
  try {
    fileBytes = await readFile(filePath);
  } catch {
    return Response.json({ error: 'file_not_found' }, { status: 404 });
  }

  if (record.format === 'svg') {
    const sanitized = sanitizeSvg(fileBytes.toString('utf8'));
    return new Response(sanitized, {
      headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'private, max-age=3600' },
    });
  }

  const contentType = record.format === 'png' ? 'image/png' : 'image/jpeg';
  return new Response(fileBytes, {
    headers: { 'Content-Type': contentType, 'Cache-Control': 'private, max-age=3600' },
  });
}

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string; uploadId: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role as any, 'designer')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  const { id: displayId, uploadId } = await ctx.params;
  const db = getDb();

  const [record] = await db
    .delete(displayUploads)
    .where(and(eq(displayUploads.id, uploadId), eq(displayUploads.displayId, displayId)))
    .returning();

  if (!record) return Response.json({ error: 'not_found' }, { status: 404 });

  const filePath = fileIdToPath(record.fileId, record.format as 'svg' | 'png' | 'jpeg');
  try {
    await unlink(filePath);
  } catch {
    // file already gone — not an error
  }

  return new Response(null, { status: 204 });
}
