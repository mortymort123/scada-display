import { evaluate } from 'mathjs';
import { dataSourceManager } from './data-source-manager';

export interface TagBindingRow {
  tagId: string;
  dataSourceId: string;
  queryMode: 'builder' | 'raw';
  queryBuilder: {
    table: string;
    valueColumn: string;
    timeColumn: string;
    filterColumn: string;
    filterValue: string;
  } | null;
  queryText: string | null;
  transform: { expression: string } | null;
}

export interface TagUpdate {
  tagId: string;
  value: unknown;
  timestamp: number;
  quality: 'good' | 'error'; // 'stale' is computed client-side; server never emits it
}

interface BuilderGroup {
  dataSourceId: string;
  table: string;
  valueColumn: string;
  timeColumn: string;
  filterColumn: string;
  tags: Map<string, { filterValue: string; transform: { expression: string } | null }>;
}

interface RawBinding {
  tagId: string;
  dataSourceId: string;
  queryText: string;
}

export class BatchDbPoller {
  private builderGroups = new Map<string, BuilderGroup>();
  private rawBindings = new Map<string, RawBinding>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private cache = new Map<string, { value: unknown; timestamp: number; quality: 'good' | 'error' }>();

  constructor(private readonly emit: (update: TagUpdate) => void) {}

  async startForDisplay(bindings: TagBindingRow[], intervalSeconds: number): Promise<void> {
    for (const b of bindings) {
      if (b.queryMode === 'builder' && b.queryBuilder) {
        const qb = b.queryBuilder;
        const key = `${b.dataSourceId}:${qb.table}:${qb.filterColumn}:${qb.valueColumn}:${qb.timeColumn}`;
        if (!this.builderGroups.has(key)) {
          this.builderGroups.set(key, {
            dataSourceId: b.dataSourceId,
            table: qb.table,
            valueColumn: qb.valueColumn,
            timeColumn: qb.timeColumn,
            filterColumn: qb.filterColumn,
            tags: new Map(),
          });
        }
        this.builderGroups.get(key)!.tags.set(b.tagId, {
          filterValue: qb.filterValue,
          transform: b.transform,
        });
      } else if (b.queryMode === 'raw' && b.queryText) {
        // Transform not applied for raw SQL — user controls output via SQL directly
        this.rawBindings.set(b.tagId, {
          tagId: b.tagId,
          dataSourceId: b.dataSourceId,
          queryText: b.queryText,
        });
      }
    }

    if (this.timer) clearInterval(this.timer);
    const timer = setInterval(() => { void this.pollNow(); }, intervalSeconds * 1000);
    if (typeof (timer as NodeJS.Timer).unref === 'function') (timer as NodeJS.Timer).unref();
    this.timer = timer;

    await this.pollNow();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.builderGroups.clear();
    this.rawBindings.clear();
    this.cache.clear();
  }

  setInterval(intervalSeconds: number): void {
    if (this.timer) clearInterval(this.timer);
    const timer = setInterval(() => { void this.pollNow(); }, intervalSeconds * 1000);
    if (typeof (timer as NodeJS.Timer).unref === 'function') (timer as NodeJS.Timer).unref();
    this.timer = timer;
  }

  async pollNow(): Promise<void> {
    await Promise.all([
      ...[...this.builderGroups.entries()].map(([key, group]) => this.pollBuilderGroup(key, group)),
      ...[...this.rawBindings.values()].map((rb) => this.pollRawBinding(rb)),
    ]);
  }

  getBatchUpdate(tagIds: string[]): TagUpdate[] {
    return tagIds.flatMap((id) => {
      const c = this.cache.get(id);
      return c ? [{ tagId: id, ...c }] : [];
    });
  }

  activeGroupCount(): number {
    return this.builderGroups.size;
  }

  activeRawCount(): number {
    return this.rawBindings.size;
  }

  private async pollBuilderGroup(_key: string, group: BuilderGroup): Promise<void> {
    const tagEntries = [...group.tags.entries()];
    if (!tagEntries.length) return;

    const filterValues = tagEntries.map(([, t]) => t.filterValue);

    try {
      const pool = await dataSourceManager.getPool(group.dataSourceId);
      const client = await pool.connect();
      try {
        await client.query('BEGIN READ ONLY');
        await client.query("SET LOCAL statement_timeout = '5000ms'");
        const result = await client.query(
          `SELECT DISTINCT ON (${group.filterColumn})
             ${group.filterColumn} AS filter_val,
             ${group.valueColumn} AS value,
             ${group.timeColumn} AS ts
           FROM ${group.table}
           WHERE ${group.filterColumn} = ANY($1)
           ORDER BY ${group.filterColumn}, ${group.timeColumn} DESC`,
          [filterValues],
        );
        await client.query('COMMIT');

        for (const row of result.rows as Array<{ filter_val: string; value: unknown; ts: unknown }>) {
          for (const [tagId, info] of group.tags) {
            if (info.filterValue !== row.filter_val) continue;
            let value: unknown = row.value;
            if (info.transform?.expression && typeof value === 'number') {
              try {
                const r = evaluate(info.transform.expression, { value });
                if (typeof r === 'number' && isFinite(r)) value = r;
              } catch { /* use raw */ }
            }
            const rawTs = row.ts instanceof Date ? row.ts.getTime() : Number(row.ts);
            const sensorTs = isFinite(rawTs) && rawTs > 0 ? rawTs : Date.now();
            const update: TagUpdate = { tagId, value, timestamp: sensorTs, quality: 'good' };
            this.cache.set(tagId, update);
            this.emit(update);
          }
        }
      } catch (innerErr) {
        try { await client.query('ROLLBACK'); } catch { /* ignore */ }
        throw innerErr;
      } finally {
        client.release();
      }
    } catch {
      const ts = Date.now();
      for (const [tagId] of group.tags) {
        const update: TagUpdate = { tagId, value: null, timestamp: ts, quality: 'error' };
        this.cache.set(tagId, update);
        this.emit(update);
      }
    }
  }

  private async pollRawBinding(rb: RawBinding): Promise<void> {
    try {
      const pool = await dataSourceManager.getPool(rb.dataSourceId);
      const client = await pool.connect();
      try {
        await client.query('BEGIN READ ONLY');
        await client.query("SET LOCAL statement_timeout = '5000ms'");
        const result = await client.query(rb.queryText);
        await client.query('COMMIT');

        const row = (result.rows as Array<{ value: unknown }>)[0];
        const value = row?.value ?? null;
        const update: TagUpdate = { tagId: rb.tagId, value, timestamp: Date.now(), quality: 'good' };
        this.cache.set(rb.tagId, update);
        this.emit(update);
      } catch (innerErr) {
        try { await client.query('ROLLBACK'); } catch { /* ignore */ }
        throw innerErr;
      } finally {
        client.release();
      }
    } catch {
      const update: TagUpdate = { tagId: rb.tagId, value: null, timestamp: Date.now(), quality: 'error' };
      this.cache.set(rb.tagId, update);
      this.emit(update);
    }
  }
}
