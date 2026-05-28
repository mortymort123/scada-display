import { z } from 'zod';
import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/rbac';
import { dataSourceManager } from '@/lib/data-source-manager';

const Body = z.object({
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535),
  database: z.string().min(1),
  schema: z.string().optional(),
  username: z.string().min(1),
  password: z.string().min(1),
  sslMode: z.enum(['disable', 'require', 'verify-full']),
});

export async function POST(req: Request): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthorized' }, { status: 401 });
  if (!hasRole(session.user.role as 'admin' | 'designer' | 'viewer', 'admin')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ error: 'invalid_json' }, { status: 400 });
  }

  const parsed = Body.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: 'invalid_input', issues: parsed.error.flatten() }, { status: 400 });
  }

  try {
    await dataSourceManager.testWithConfig(parsed.data);
    return Response.json({ ok: true });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return Response.json({ ok: false, error: message });
  }
}
