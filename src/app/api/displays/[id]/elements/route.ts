import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { displayElements, displayConnectors } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';

const styleSchema = z.record(z.unknown());

const elementSchema = z.object({
  id: z.string().uuid(),
  elementType: z.string().max(50),
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().positive(),
  height: z.number().finite().positive(),
  zIndex: z.number().int().min(1),
  label: z.string().nullable(),
  style: styleSchema.default({}),
  uploadId: z.string().uuid().nullable().optional(),
});

const connectorSchema = z.object({
  id: z.string().uuid(),
  sourceId: z.string().uuid(),
  targetId: z.string().uuid(),
  sourceHandle: z.string().max(20).nullable(),
  targetHandle: z.string().max(20).nullable(),
  label: z.string().nullable(),
  style: styleSchema.default({}),
});

const PutBody = z.object({
  elements: z.array(elementSchema).max(500),
  connectors: z.array(connectorSchema).max(500),
});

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

  const parsed = PutBody.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: 'invalid_input', issues: parsed.error.flatten() }, { status: 400 });
  }
  const body = parsed.data;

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
          uploadId: el.uploadId ?? null,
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
