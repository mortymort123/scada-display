import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/rbac';
import { getSchema } from '@/lib/schema-cache';

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'designer')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  const { id } = await ctx.params;

  try {
    const schema = await getSchema(id);
    return Response.json(schema);
  } catch {
    return Response.json({ error: 'schema_fetch_failed' }, { status: 500 });
  }
}
