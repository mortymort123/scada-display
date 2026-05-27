import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/rbac';
import { dataSourceManager } from '@/lib/data-source-manager';

export async function POST(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }
  if (!hasRole(session.user.role as 'admin' | 'designer' | 'viewer', 'admin')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  const { id } = await ctx.params;

  try {
    await dataSourceManager.testConnection(id);
    return Response.json({ ok: true });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return Response.json({ ok: false, error: message });
  }
}
