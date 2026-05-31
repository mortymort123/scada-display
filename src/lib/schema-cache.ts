import { dataSourceManager } from './data-source-manager';

export interface Column {
  name: string;
  type: string;
}

export interface SchemaInfo {
  tables: Record<string, Column[]>;
}

const cache = new Map<string, { data: SchemaInfo; fetchedAt: number }>();
const TTL_MS = 5 * 60 * 1000;

export async function getSchema(dataSourceId: string): Promise<SchemaInfo> {
  const entry = cache.get(dataSourceId);
  if (entry && Date.now() - entry.fetchedAt < TTL_MS) return entry.data;

  const pool = await dataSourceManager.getPool(dataSourceId);
  const client = await pool.connect();
  try {
    const result = await client.query(`
      SELECT table_name, column_name, data_type
      FROM information_schema.columns
      WHERE table_schema = 'public'
      ORDER BY table_name, ordinal_position
    `);

    const tables: Record<string, Column[]> = {};
    for (const row of result.rows as Array<{
      table_name: string;
      column_name: string;
      data_type: string;
    }>) {
      if (!tables[row.table_name]) tables[row.table_name] = [];
      tables[row.table_name].push({ name: row.column_name, type: row.data_type });
    }

    const data: SchemaInfo = { tables };
    cache.set(dataSourceId, { data, fetchedAt: Date.now() });
    return data;
  } finally {
    client.release();
  }
}

export function invalidateSchema(dataSourceId: string): void {
  cache.delete(dataSourceId);
}
