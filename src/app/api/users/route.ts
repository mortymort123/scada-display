import { NextRequest } from 'next/server';
import { z } from 'zod';
import { desc } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { users } from '@/lib/db/schema';
import { hashPassword } from '@/lib/password';
import { logAudit } from '@/lib/audit';
import { ROLES } from '@/lib/rbac';

const CreateBody = z.object({
  username: z.string().regex(/^[a-z0-9._-]{3,100}$/, 'invalid username'),
  email: z.string().email(),
  password: z.string().min(8, 'password must be >= 8 chars'),
  role: z.enum(ROLES),
  displayName: z.string().max(255).optional(),
});

export async function GET(): Promise<Response> {
  const db = getDb();
  const rows = await db
    .select({
      id: users.id,
      username: users.username,
      email: users.email,
      displayName: users.displayName,
      role: users.role,
      isActive: users.isActive,
      lastLogin: users.lastLogin,
      createdAt: users.createdAt,
    })
    .from(users)
    .orderBy(desc(users.createdAt));
  return Response.json(rows);
}

export async function POST(req: NextRequest | Request): Promise<Response> {
  const session = await auth();
  const adminId = session?.user?.id ?? null;
  const ip = (req.headers as Headers).get?.('x-forwarded-for') ?? null;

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
  const passwordHash = await hashPassword(body.password);

  try {
    const [created] = await db
      .insert(users)
      .values({
        username: body.username,
        email: body.email,
        passwordHash,
        role: body.role,
        displayName: body.displayName ?? null,
      })
      .returning({ id: users.id, username: users.username, role: users.role });

    await logAudit({
      db,
      userId: adminId,
      action: 'user.create',
      resourceType: 'user',
      resourceId: created.id,
      details: { id: created.id, username: created.username, role: created.role },
      ipAddress: ip,
    });
    return Response.json(created, { status: 201 });
  } catch (e: unknown) {
    // Postgres unique violation = code 23505
    if (e && typeof e === 'object' && 'code' in e && (e as { code: string }).code === '23505') {
      return Response.json({ error: 'username_or_email_taken' }, { status: 409 });
    }
    throw e;
  }
}
