import { evaluate } from 'mathjs';
import { dataSourceManager } from './data-source-manager';

export interface TagBindingRow {
  tagId: string;
  dataSourceId: string;
  queryBuilder: {
    table: string;
    valueColumn: string;
    timeColumn: string;
    filterColumn: string;
    filterValue: string;
  };
  pollInterval: number;
  transform: { expression: string } | null;
}

export interface TagUpdate {
  tagId: string;
  value: unknown;
  timestamp: number;
  quality: 'good' | 'error';
}

interface PollGroup {
  dataSourceId: string;
  table: string;
  valueColumn: string;
  timeColumn: string;
  filterColumn: string;
  pollInterval: number;
  tags: Map<string, { filterValue: string; transform: { expression: string } | null }>;
}

export class BatchDbPoller {
  private groups = new Map<string, PollGroup>();
  private timers = new Map<string, ReturnType<typeof setInterval>>();
  private displayTags = new Map<string, string[]>();
  private cache = new Map<string, { value: unknown; timestamp: number; quality: 'good' | 'error' }>();

  constructor(private readonly emit: (update: TagUpdate) => void) {}

  async startForDisplay(displayId: string, bindings: TagBindingRow[]): Promise<void> {
    if (this.displayTags.has(displayId)) this.stopForDisplay(displayId);
    this.displayTags.set(displayId, bindings.map((b) => b.tagId));

    for (const b of bindings) {
      const key = `${b.dataSourceId}:${b.queryBuilder.table}:${b.queryBuilder.filterColumn}:${b.queryBuilder.valueColumn}:${b.queryBuilder.timeColumn}:${b.pollInterval}`;
      if (!this.groups.has(key)) {
        this.groups.set(key, {
          dataSourceId: b.dataSourceId,
          table: b.queryBuilder.table,
          valueColumn: b.queryBuilder.valueColumn,
          timeColumn: b.queryBuilder.timeColumn,
          filterColumn: b.queryBuilder.filterColumn,
          pollInterval: b.pollInterval,
          tags: new Map(),
        });
      }
      this.groups.get(key)!.tags.set(b.tagId, {
        filterValue: b.queryBuilder.filterValue,
        transform: b.transform,
      });
    }

    for (const [key, group] of this.groups) {
      if (this.timers.has(key)) continue;
      // Set timer first to prevent concurrent entry from re-creating it
      const timer = setInterval(() => this.pollGroup(key, group), group.pollInterval * 1000);
      timer.unref();
      this.timers.set(key, timer);
      // Then do initial poll (awaited for test compatibility)
      await this.pollGroup(key, group);
    }
  }

  stopForDisplay(displayId: string): void {
    const tagIds = this.displayTags.get(displayId) ?? [];
    this.displayTags.delete(displayId);

    for (const [key, group] of this.groups) {
      for (const tagId of tagIds) {
        group.tags.delete(tagId);
        this.cache.delete(tagId);
      }
      if (group.tags.size === 0) {
        this.groups.delete(key);
        const timer = this.timers.get(key);
        if (timer) {
          clearInterval(timer);
          this.timers.delete(key);
        }
      }
    }
  }

  getBatchUpdate(tagIds: string[]): TagUpdate[] {
    return tagIds.flatMap((id) => {
      const c = this.cache.get(id);
      return c ? [{ tagId: id, ...c }] : [];
    });
  }

  activeGroupCount(): number {
    return this.groups.size;
  }

  private async pollGroup(key: string, group: PollGroup): Promise<void> {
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
             ${group.valueColumn} AS value
           FROM ${group.table}
           WHERE ${group.filterColumn} = ANY($1)
           ORDER BY ${group.filterColumn}, ${group.timeColumn} DESC`,
          [filterValues],
        );
        await client.query('COMMIT');

        for (const row of result.rows) {
          for (const [tagId, info] of group.tags) {
            if (info.filterValue !== row.filter_val) continue;
            let value: unknown = row.value;
            if (info.transform?.expression && typeof value === 'number') {
              try {
                const result2 = evaluate(info.transform.expression, { value });
                if (typeof result2 === 'number' && isFinite(result2)) value = result2;
              } catch { /* use raw */ }
            }
            const update: TagUpdate = { tagId, value, timestamp: Date.now(), quality: 'good' };
            this.cache.set(tagId, update);
            this.emit(update);
          }
        }
      } catch (innerErr) {
        try { await client.query('ROLLBACK'); } catch { /* ignore rollback failure */ }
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
}
