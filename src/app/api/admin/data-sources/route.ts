import { z } from 'zod';
import { desc } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { dataSources } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';
import { encrypt } from '@/lib/crypto';

const CreateBody = z.object({
  name: z.string().min(1).max(255),
  host: z.string().min(1).max(255),
  port: z.number().int().min(1).max(65535).default(5432),
  database: z.string().min(1).max(255),
  schema: z.string().min(1).max(255).default('public'),
  username: z.string().min(1).max(255),
  password: z.string().min(1),
  sslMode: z.enum(['disable', 'require', 'verify-full']).default('require'),
});

function omitPassword<T extends { passwordEnc?: unknown }>(row: T) {
  const { passwordEnc: _, ...rest } = row;
  return rest;
}

export async function GET(): Promise<Response> {
  const session = await auth();
  if (!session?.user) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }
  if (!hasRole(session.user.role as 'admin' | 'designer' | 'viewer', 'admin')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  const db = getDb();
  const rows = await db
    .select()
    .from(dataSources)
    .orderBy(desc(dataSources.createdAt));

  return Response.json(rows.map(omitPassword));
}

export async function POST(req: Request): Promise<Response> {
  const session = await auth();
  if (!session?.user) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }
  if (!hasRole(session.user.role as 'admin' | 'designer' | 'viewer', 'admin')) {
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
    return Response.json(
      { error: 'invalid_input', issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const body = parsed.data;
  const db = getDb();

  const [created] = await db
    .insert(dataSources)
    .values({
      name: body.name,
      host: body.host,
      port: body.port,
      database: body.database,
      schema: body.schema,
      username: body.username,
      passwordEnc: encrypt(body.password),
      sslMode: body.sslMode,
      createdBy: session.user.id,
    })
    .returning();

  return Response.json(omitPassword(created), { status: 201 });
}
