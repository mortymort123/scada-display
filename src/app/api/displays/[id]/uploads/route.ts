import { randomUUID } from 'crypto';
import { mkdir, writeFile } from 'fs/promises';
import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/rbac';
import { getDb } from '@/lib/db/client';
import { displayUploads } from '@/lib/db/schema';
import { detectFormat, checkSize, extractSvgDimensions } from '@/lib/upload-validate';
import { sanitizeSvg, isSanitizedEmpty } from '@/lib/svg-sanitize';
import { fileIdToPath, getUploadDir } from '@/lib/upload-paths';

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

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return Response.json({ error: 'invalid_form_data' }, { status: 400 });
  }

  const file = formData.get('file');
  if (!(file instanceof File)) {
    return Response.json({ error: 'missing_file' }, { status: 400 });
  }

  const bytes = Buffer.from(await file.arrayBuffer());

  if (!checkSize(bytes.length)) {
    return Response.json({ error: 'file_too_large', maxMb: 20 }, { status: 400 });
  }

  const format = detectFormat(bytes);
  if (!format) {
    return Response.json({ error: 'unsupported_format' }, { status: 400 });
  }

  let width: number | null = null;
  let height: number | null = null;
  let fileContent: Buffer = bytes;

  if (format === 'svg') {
    const svgText = bytes.toString('utf8');
    const sanitized = sanitizeSvg(svgText);
    if (isSanitizedEmpty(sanitized)) {
      return Response.json({ error: 'svg_sanitization_failed' }, { status: 400 });
    }
    fileContent = Buffer.from(sanitized, 'utf8');
    const dims = extractSvgDimensions(sanitized);
    width = dims.width;
    height = dims.height;
  } else {
    try {
      const { default: sharp } = await import('sharp');
      const meta = await sharp(bytes).metadata();
      width = meta.width ?? null;
      height = meta.height ?? null;
    } catch {
      // dimensions optional — proceed without them
    }
  }

  const fileId = randomUUID();
  const filePath = fileIdToPath(fileId, format);

  const db = getDb();
  const [record] = await db
    .insert(displayUploads)
    .values({ displayId, fileId, format, width, height })
    .returning();

  try {
    await mkdir(getUploadDir(), { recursive: true });
    await writeFile(filePath, fileContent);
  } catch (err) {
    // File write failed — delete the DB row so we don't leave a dangling reference
    await db.delete(displayUploads).where(eq(displayUploads.id, record.id)).catch(() => undefined);
    throw err;
  }

  return Response.json({ uploadId: record.id, format, width, height }, { status: 201 });
}
