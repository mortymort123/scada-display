import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { dataSources, tagBindings } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';
import { encrypt } from '@/lib/crypto';
import { dataSourceManager } from '@/lib/data-source-manager';

const UpdateBody = z.object({
  name: z.string().min(1).max(255).optional(),
  host: z.string().min(1).max(255).optional(),
  port: z.number().int().min(1).max(65535).optional(),
  database: z.string().min(1).max(255).optional(),
  schema: z.string().min(1).max(255).optional(),
  username: z.string().min(1).max(255).optional(),
  password: z.string().min(1).optional(),
  sslMode: z.enum(['disable', 'require', 'verify-full']).optional(),
});

function omitPassword<T extends { passwordEnc?: unknown }>(row: T) {
  const { passwordEnc: _, ...rest } = row;
  return rest;
}

function adminOnly(session: { user?: { role?: string } } | null): Response | null {
  if (!session?.user) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }
  if (!hasRole(session.user.role as 'admin' | 'designer' | 'viewer', 'admin')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }
  return null;
}

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  const guard = adminOnly(session);
  if (guard) return guard;

  const { id } = await ctx.params;
  const db = getDb();

  const [row] = await db
    .select()
    .from(dataSources)
    .where(eq(dataSources.id, id))
    .limit(1);

  if (!row) {
    return Response.json({ error: 'not_found' }, { status: 404 });
  }

  return Response.json(omitPassword(row));
}

export async function PUT(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  const guard = adminOnly(session);
  if (guard) return guard;

  const { id } = await ctx.params;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ error: 'invalid_json' }, { status: 400 });
  }

  const parsed = UpdateBody.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      { error: 'invalid_input', issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const body = parsed.data;
  const db = getDb();

  const [existing] = await db
    .select()
    .from(dataSources)
    .where(eq(dataSources.id, id))
    .limit(1);

  if (!existing) {
    return Response.json({ error: 'not_found' }, { status: 404 });
  }

  const updates: Partial<typeof dataSources.$inferInsert> & { updatedAt: Date } = {
    updatedAt: new Date(),
  };

  if (body.name !== undefined) updates.name = body.name;
  if (body.host !== undefined) updates.host = body.host;
  if (body.port !== undefined) updates.port = body.port;
  if (body.database !== undefined) updates.database = body.database;
  if (body.schema !== undefined) updates.schema = body.schema;
  if (body.username !== undefined) updates.username = body.username;
  if (body.password !== undefined) updates.passwordEnc = encrypt(body.password);
  if (body.sslMode !== undefined) updates.sslMode = body.sslMode;

  const [updated] = await db
    .update(dataSources)
    .set(updates)
    .where(eq(dataSources.id, id))
    .returning();

  if (!updated) return Response.json({ error: 'not_found' }, { status: 404 });
  dataSourceManager.destroyPool(id);

  return Response.json(omitPassword(updated));
}

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  const guard = adminOnly(session);
  if (guard) return guard;

  const { id } = await ctx.params;
  const db = getDb();

  const [existing] = await db
    .select({ id: dataSources.id })
    .from(dataSources)
    .where(eq(dataSources.id, id))
    .limit(1);

  if (!existing) {
    return Response.json({ error: 'not_found' }, { status: 404 });
  }

  const bindings = await db
    .select({ id: tagBindings.id })
    .from(tagBindings)
    .where(eq(tagBindings.dataSourceId, id))
    .limit(1);

  if (bindings.length > 0) {
    return Response.json({ error: 'has_tag_bindings' }, { status: 400 });
  }

  await db.delete(dataSources).where(eq(dataSources.id, id));
  dataSourceManager.destroyPool(id);

  return new Response(null, { status: 204 });
}
