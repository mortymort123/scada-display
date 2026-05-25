import { or, eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { displayElements, displayConnectors } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string; elementId: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'designer')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  const { elementId } = await ctx.params;
  const db = getDb();

  await db.transaction(async (tx) => {
    await tx
      .delete(displayConnectors)
      .where(
        or(
          eq(displayConnectors.sourceId, elementId),
          eq(displayConnectors.targetId, elementId),
        ),
      );
    await tx.delete(displayElements).where(eq(displayElements.id, elementId));
  });

  return new Response(null, { status: 204 });
}
