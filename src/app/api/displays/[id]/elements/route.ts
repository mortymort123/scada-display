import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { displayElements, displayConnectors } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';
import type { DbElementPayload, DbConnectorPayload } from '@/lib/canvas/flow-to-db';

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });

  const { id } = await ctx.params;
  const db = getDb();

  const elements = await db
    .select()
    .from(displayElements)
    .where(eq(displayElements.displayId, id));

  const connectors = await db
    .select()
    .from(displayConnectors)
    .where(eq(displayConnectors.displayId, id));

  return Response.json({ elements, connectors });
}

export async function PUT(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'designer')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  const { id } = await ctx.params;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ error: 'invalid_json' }, { status: 400 });
  }

  const body = raw as {
    elements: DbElementPayload[];
    connectors: DbConnectorPayload[];
  };

  const db = getDb();

  await db.transaction(async (tx) => {
    await tx.delete(displayConnectors).where(eq(displayConnectors.displayId, id));
    await tx.delete(displayElements).where(eq(displayElements.displayId, id));

    if (body.elements.length > 0) {
      await tx.insert(displayElements).values(
        body.elements.map((el) => ({
          id: el.id,
          displayId: id,
          elementType: el.elementType,
          x: el.x,
          y: el.y,
          width: el.width,
          height: el.height,
          zIndex: el.zIndex,
          label: el.label,
          style: el.style,
        })),
      );
    }

    if (body.connectors.length > 0) {
      await tx.insert(displayConnectors).values(
        body.connectors.map((c) => ({
          id: c.id,
          displayId: id,
          sourceId: c.sourceId,
          targetId: c.targetId,
          sourceHandle: c.sourceHandle,
          targetHandle: c.targetHandle,
          label: c.label,
          style: c.style,
        })),
      );
    }
  });

  return Response.json({ ok: true });
}
