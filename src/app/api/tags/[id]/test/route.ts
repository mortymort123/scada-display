import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { tagBindings } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';
import { dataSourceManager } from '@/lib/data-source-manager';
import { validateRawQuery } from '@/lib/query-validation';

export async function POST(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const session = await auth();
  if (!session?.user) return Response.json({ error: 'unauthenticated' }, { status: 401 });
  if (!hasRole(session.user.role, 'designer')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  const { id: tagId } = await ctx.params;
  const db = getDb();

  const [binding] = await db
    .select()
    .from(tagBindings)
    .where(eq(tagBindings.tagId, tagId))
    .limit(1);

  if (!binding) return Response.json({ error: 'no_binding' }, { status: 404 });

  const queryMode = (binding.queryMode ?? 'builder') as 'builder' | 'raw';

  if (queryMode === 'raw' && !hasRole(session.user.role, 'admin')) {
    return Response.json({ error: 'forbidden' }, { status: 403 });
  }

  let client: { query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>; release: () => void } | null = null;
  try {
    const pool = await dataSourceManager.getPool(binding.dataSourceId);
    client = await pool.connect();
    await client.query('BEGIN READ ONLY');
    await client.query("SET LOCAL statement_timeout = '3000ms'");

    let value: unknown = null;
    let timestamp: unknown = null;
    let rowCount = 0;

    if (queryMode === 'builder') {
      const qb = binding.queryBuilder as {
        table: string;
        valueColumn: string;
        timeColumn: string;
        filterColumn: string;
        filterValue: string;
      };
      const IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_.]*$/;
      if (![qb.table, qb.valueColumn, qb.timeColumn, qb.filterColumn].every((s) => IDENT_RE.test(s))) {
        return Response.json({ error: 'invalid_query_config' }, { status: 400 });
      }
      const result = await client.query(
        `SELECT ${qb.valueColumn} AS value, ${qb.timeColumn} AS ts FROM ${qb.table} WHERE ${qb.filterColumn} = $1 ORDER BY ${qb.timeColumn} DESC LIMIT 1`,
        [qb.filterValue],
      );
      const row = (result.rows as Array<{ value: unknown; ts: unknown }>)[0];
      value = row?.value ?? null;
      timestamp = row?.ts ?? null;
      rowCount = result.rows.length;
    } else {
      const queryText = binding.queryText as string;
      const validation = validateRawQuery(queryText);
      if (!validation.valid) {
        return Response.json({ error: 'invalid_query', message: validation.error }, { status: 400 });
      }
      const result = await client.query(queryText);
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
