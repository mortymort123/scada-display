import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/rbac';
import { invalidateSchema, getSchema } from '@/lib/schema-cache';

export async function POST(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'admin')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  const { id } = await ctx.params;

  try {
    invalidateSchema(id);
    const schema = await getSchema(id);
    return Response.json(schema);
  } catch {
    return Response.json({ error: 'schema_fetch_failed' }, { status: 500 });
  }
}
