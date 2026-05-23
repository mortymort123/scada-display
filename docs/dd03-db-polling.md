### Deep Dive 3: DB Query Polling

For tags bound to SQL queries, a **batched** polling scheduler runs on the server. Instead of one timer per tag (which creates redundant queries when multiple tags read from the same table), the poller groups tags by `(table, poll_interval)` and fires one query per group:

```ts
interface PollGroup {
  table: string;
  valueColumn: string;
  timeColumn: string;
  filterColumn: string;
  pollInterval: number;
  tags: Map<string, { tagId: string; filterValue: string; transform?: Transform }>;
}

> **Naming convention note:** The TypeScript interface above uses camelCase (e.g., `valueColumn`), but the corresponding JSONB in PostgreSQL uses snake_case (e.g., `value_column`). The ORM or query builder automatically maps between the two—no manual conversion needed.

class BatchDbPoller {
  private activeGroups: Map<string, NodeJS.Timer> = new Map();

  // Group tags by their table + interval, then start one poller per group
  startPollingForDisplay(displayId: string, bindings: TagBinding[], pool: Pool) {
    const groups = new Map<string, PollGroup>();

    for (const b of bindings) {
      if (!b.queryBuilder) continue; // skip raw-SQL bindings (polled individually)
      const qb = b.queryBuilder;
      const groupKey = `${qb.table}:${b.pollInterval}`;

      if (!groups.has(groupKey)) {
        groups.set(groupKey, {
          table: qb.table,
          valueColumn: qb.value_column,
          timeColumn: qb.time_column,
          filterColumn: qb.filter_column,
          pollInterval: b.pollInterval,
          tags: new Map(),
        });
      }
      groups.get(groupKey)!.tags.set(b.tagId, {
        tagId: b.tagId,
        filterValue: qb.filter_value,
        transform: b.transform,
      });
    }

    for (const [groupKey, group] of groups) {
      if (this.activeGroups.has(groupKey)) continue;

      const poll = async () => {
        try {
          const filterValues = [...group.tags.values()].map(t => t.filterValue);

          // ONE query for all tags in this group
          const result = await pool.query(`
            SELECT DISTINCT ON (${group.filterColumn})
              ${group.filterColumn} AS filter_val,
              ${group.valueColumn} AS value
            FROM ${group.table}
            WHERE ${group.filterColumn} = ANY($1)
            ORDER BY ${group.filterColumn}, ${group.timeColumn} DESC
          `, [filterValues]);

          // Distribute results to individual tags
          for (const row of result.rows) {
            for (const [tagId, tagInfo] of group.tags) {
              if (tagInfo.filterValue === row.filter_val) {
                let value = row.value;
                // Apply transform if configured
                if (tagInfo.transform?.expression) {
                  value = evaluateTransform(tagInfo.transform.expression, value);
                }
                this.wsServer.broadcastTagUpdate(tagId, value);
              }
            }
          }
        } catch (err) {
          // Broadcast error to all tags in the group
          for (const [tagId] of group.tags) {
            this.wsServer.broadcastError(tagId, err.message);
          }
        }
      };

      poll(); // Immediate first poll
      this.activeGroups.set(groupKey, setInterval(poll, group.pollInterval * 1000));
    }
  }

  stopPollingForDisplay(displayId: string) {
    // Clean up groups that no longer have active viewers
    // (implementation tracks displayId → groupKeys)
  }
}
```

This batching is significant: a display with 30 temperature sensors reading from `sensor_readings` every 10 seconds fires **1 query per cycle instead of 30**. The `DISTINCT ON` pattern fetches the latest value for each sensor in a single pass. For tags using raw SQL (admin mode), those still poll individually since their queries can't be batched.

**For raw SQL queries (admin-only),** the poller falls back to individual polling with the same structure as before, but with `statement_timeout` enforced at the connection level.

**SQL injection risk:** The `query_text` is authored by your operators, not by end-users on the internet. But if you want defense in depth, you can restrict queries to `SELECT` only (reject anything with `INSERT`, `UPDATE`, `DELETE`, `DROP`) and run them against a read-only Postgres role. This is strongly recommended.
