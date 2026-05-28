import { z } from 'zod';
import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/rbac';
import { dataSourceManager } from '@/lib/data-source-manager';

const Body = z.object({
  dataSourceId: z.string().uuid(),
  queryBuilder: z.object({
    table: z.string(),
    valueColumn: z.string(),
    timeColumn: z.string(),
    filterColumn: z.string(),
    filterValue: z.string(),
  }),
  transform: z.object({ expression: z.string() }).nullable().optional(),
});

export async function POST(req: Request): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'designer')) {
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

  const { dataSourceId, queryBuilder: qb } = parsed.data;

  const IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_.]*$/;
  if (![qb.table, qb.valueColumn, qb.timeColumn, qb.filterColumn].every((s) => IDENT_RE.test(s))) {
    return Response.json({ error: 'invalid_query_config' }, { status: 400 });
  }

  let client: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>; release: () => void } | null = null;
  try {
    const pool = await dataSourceManager.getPool(dataSourceId);
    client = await pool.connect();
    await client.query('BEGIN READ ONLY');
    await client.query("SET LOCAL statement_timeout = '3000ms'");
    const result = await client.query(
      `SELECT ${qb.valueColumn} AS value, ${qb.timeColumn} AS ts FROM ${qb.table} WHERE ${qb.filterColumn} = $1 ORDER BY ${qb.timeColumn} DESC LIMIT 1`,
      [qb.filterValue],
    );
    const row = (result.rows as Array<{ value: unknown; ts: unknown }>)[0];
    return Response.json({ value: row?.value ?? null, timestamp: row?.ts ?? null });
  } catch {
    return Response.json({ error: 'query_failed' }, { status: 500 });
  } finally {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
      client.release();
    }
  }
}
