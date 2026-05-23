import { NextRequest } from 'next/server';
import { z } from 'zod';
import { eq, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { users } from '@/lib/db/schema';
import { logAudit, type AuditAction } from '@/lib/audit';
import { ROLES } from '@/lib/rbac';
import { wouldRemoveLastAdmin } from '@/lib/admin-guards';
import type * as schema from '@/lib/db/schema';

const PatchBody = z.union([
  z.object({ role: z.enum(ROLES) }).strict(),
  z.object({ isActive: z.boolean() }).strict(),
]);

export async function PATCH(
  req: NextRequest | Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  const callerId = session?.user?.id ?? null;
  const ip = (req.headers as Headers).get?.('x-forwarded-for') ?? null;
  const { id: targetId } = await ctx.params;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ error: 'invalid_json' }, { status: 400 });
  }
  const parsed = PatchBody.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      { error: 'invalid_input', issues: parsed.error.flatten() },
      { status: 400 },
    );
  }
  const body = parsed.data;

  if (callerId && callerId === targetId) {
    if ('role' in body) {
      return Response.json({ error: 'cannot_change_own_role' }, { status: 400 });
    }
    if ('isActive' in body && body.isActive === false) {
      return Response.json({ error: 'cannot_deactivate_self' }, { status: 400 });
    }
  }

  const db = getDb();
  return await db.transaction(async (tx) => {
    const txDb = tx as unknown as NodePgDatabase<typeof schema>;
    // Lock the target row to serialise concurrent admin edits.
    await tx.execute(sql`SELECT id FROM scada_app.users WHERE id = ${targetId} FOR UPDATE`);

    const [before] = await tx
      .select({ role: users.role, isActive: users.isActive })
      .from(users)
      .where(eq(users.id, targetId))
      .limit(1);
    if (!before) {
      return Response.json({ error: 'not_found' }, { status: 404 });
    }

    if (await wouldRemoveLastAdmin(txDb, targetId, body)) {
      return Response.json({ error: 'would_remove_last_admin' }, { status: 409 });
    }

    let action: AuditAction;
    let details: Record<string, unknown>;
    if ('role' in body) {
      await tx
        .update(users)
        .set({ role: body.role, updatedAt: new Date() })
        .where(eq(users.id, targetId));
      action = 'user.role_change';
      details = { before: before.role, after: body.role };
    } else {
      await tx
        .update(users)
        .set({ isActive: body.isActive, updatedAt: new Date() })
        .where(eq(users.id, targetId));
      action = 'user.deactivate';
      details = { before: before.isActive, after: body.isActive };
    }
    await logAudit({
      db: txDb,
      userId: callerId,
      action,
      resourceType: 'user',
      resourceId: targetId,
      details,
      ipAddress: ip,
    });
    return Response.json({ ok: true });
  });
}

// TODO: POST /api/users/[id]/reset-password (Phase 11)
