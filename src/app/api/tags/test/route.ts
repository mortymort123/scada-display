import { z } from 'zod';
import { auth } from '@/lib/auth';
import { hasRole } from '@/lib/rbac';
import { dataSourceManager } from '@/lib/data-source-manager';
import { validateRawQuery } from '@/lib/query-validation';

const identifier = z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_.]*$/).min(1).max(128);

const Body = z.discriminatedUnion('queryMode', [
  z.object({
    queryMode: z.literal('builder'),
    dataSourceId: z.string().uuid(),
    queryBuilder: z.object({
      table: identifier,
      valueColumn: identifier,
      timeColumn: identifier,
      filterColumn: identifier,
      filterValue: z.string(),
    }),
    transform: z.object({ expression: z.string() }).nullable().optional(),
  }),
  z.object({
    queryMode: z.literal('raw'),
    dataSourceId: z.string().uuid(),
    queryText: z.string().min(1),
  }),
]);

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

  if (parsed.data.queryMode === 'raw' && !hasRole(session.user.role, 'admin')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  let client: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>; release: () => void } | null = null;
  try {
    const pool = await dataSourceManager.getPool(parsed.data.dataSourceId);
    client = await pool.connect();
    await client.query('BEGIN READ ONLY');
    await client.query("SET LOCAL statement_timeout = '3000ms'");

    let value: unknown = null;
    let timestamp: unknown = null;

    let rowCount = 0;

    if (parsed.data.queryMode === 'builder') {
      const qb = parsed.data.queryBuilder;
      const result = await client.query(
        `SELECT ${qb.valueColumn} AS value, ${qb.timeColumn} AS ts FROM ${qb.table} WHERE ${qb.filterColumn} = $1 ORDER BY ${qb.timeColumn} DESC LIMIT 1`,
        [qb.filterValue],
      );
      const row = (result.rows as Array<{ value: unknown; ts: unknown }>)[0];
      value = row?.value ?? null;
      timestamp = row?.ts ?? null;
      rowCount = result.rows.length;
    } else {
      const validation = validateRawQuery(parsed.data.queryText);
      if (!validation.valid) {
        return Response.json({ error: 'invalid_query', message: validation.error }, { status: 400 });
      }
      const result = await client.query(parsed.data.queryText);
      const row = (result.rows as Array<{ value: unknown }>)[0];
      value = row?.value ?? null;
      rowCount = result.rows.length;
    }

    return Response.json({ value, timestamp, rowCount });
  } catch {
    return Response.json({ error: 'query_failed' }, { status: 500 });
  } finally {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
      client.release();
    }
  }
}
