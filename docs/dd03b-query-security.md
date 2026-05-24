### Deep Dive 3b: Query Binding Security — How Grafana Does It and What We Learn

This is a critical design area that deserves careful analysis. Grafana's approach to SQL data sources is instructive — both as a model and as a cautionary tale.

**How Grafana handles query binding:**

Grafana takes an explicit "pass-through" approach to data source queries. When an editor creates a panel with a PostgreSQL data source, they write raw SQL directly in the panel editor. That raw SQL is sent from the browser to the Grafana backend via `POST /api/ds/query`, and the backend forwards it to the database using whatever credentials the data source is configured with. Grafana does not parse, validate, or sanitize the SQL in any way.

This is by design. As Grafana Labs states officially: "Authenticated users in Grafana have the same permissions as the user configured for the underlying data source. This is not a security issue, but is in fact the intended and documented behavior." Their position is that query capability is the data source's responsibility, not Grafana's.

**Where this has caused problems:**

This design has been repeatedly flagged as a vulnerability by security researchers. The `/api/ds/query` endpoint accepts a `rawSql` parameter, and any authenticated user — including viewers — can craft arbitrary SQL by modifying the POST request in browser developer tools. If the data source is configured with a database user that has write permissions, a viewer can `DROP TABLE` or exfiltrate data from tables not exposed in any dashboard. Grafana's security team does not consider this a vulnerability, but multiple CVE-adjacent reports have been published. In practice, a viewer can see the raw SQL of every panel and construct their own queries against the same data source.

**Grafana's recommended mitigations:**

1. Configure the database user for each data source with **read-only permissions** — `SELECT` only, no `INSERT`, `UPDATE`, `DELETE`, `DROP`.
2. Use `GRANT SELECT ON specific_table` to restrict which tables the data source user can access — don't grant `SELECT` on the entire schema.
3. In Grafana Enterprise, use **data source permissions** to restrict which Grafana users/teams can query which data sources.
4. Disable the **Explore** feature for viewers (Explore lets users write freeform queries; disabling it forces them through pre-built dashboards only).
5. For public-facing dashboards, use **Public Dashboards** mode, which locks query execution to the exact queries stored in the dashboard — viewers cannot modify them.

**What our design should learn from this:**

Our system has a smaller attack surface than Grafana because only **designers** (not viewers) can author queries, and queries are stored server-side — viewers never see raw SQL and cannot modify it. The WebSocket protocol sends only tag values to the browser, never query text. But the risk remains: a designer can write a malicious or poorly-performing query.

**Our approach — two tiers of query safety:**

**Tier 1: Structured Query Builder (default for designers)**

The UI presents a form-based query builder, not a raw SQL editor. The designer picks from dropdowns populated by introspecting the actual database schema:

```
┌─────────────────────────────────────────────┐
│  Data Binding Configuration                 │
│                                             │
│  Source type:  [● MQTT  ○ Database query]   │
│                                             │
│  Table:        [sensor_readings      ▾]     │  ← introspected from DB
│  Value column: [value                ▾]     │  ← columns from selected table
│  Time column:  [recorded_at          ▾]     │
│  Filter column:[sensor_id            ▾]     │
│  Filter value: [TEMP-AHU-01           ]     │
│  Poll interval:[10] seconds                 │
│                                             │
│  Generated query (read-only):               │
│  ┌─────────────────────────────────────┐    │
│  │ SELECT value FROM sensor_readings   │    │
│  │ WHERE sensor_id = $1                │    │
│  │ ORDER BY recorded_at DESC LIMIT 1   │    │
│  └─────────────────────────────────────┘    │
│                                             │
│  [Test query]  [Save binding]               │
└─────────────────────────────────────────────┘
```

The backend generates the parameterized SQL from the structured inputs. The designer never types SQL. Column and table names come from validated dropdown lists. The filter value is always passed as a parameterized `$1`, never interpolated into the query string.

On application startup (and refreshable via admin panel), introspect the process database:

```ts
// Cache available tables and columns for the query builder dropdowns
async function introspectSchema(pool: Pool): Promise<SchemaInfo> {
  const result = await pool.query(`
    SELECT table_name, column_name, data_type
    FROM information_schema.columns
    WHERE table_schema = 'public'
    ORDER BY table_name, ordinal_position
  `);

  const tables = new Map<string, Column[]>();
  for (const row of result.rows) {
    if (!tables.has(row.table_name)) tables.set(row.table_name, []);
    tables.get(row.table_name)!.push({
      name: row.column_name,
      type: row.data_type,
    });
  }
  return { tables };
}
```

**Tier 2: Raw SQL (admin-only, with guardrails)**

For advanced use cases (custom joins, computed values, window functions), admins can write raw SQL. But with hard guardrails:

```ts
function validateRawQuery(sql: string): { valid: boolean; error?: string } {
  const normalized = sql.trim().toUpperCase();

  // Must start with SELECT or WITH (for CTEs)
  if (!normalized.startsWith('SELECT') && !normalized.startsWith('WITH')) {
    return { valid: false, error: 'Query must be a SELECT statement' };
  }

  // Block dangerous statements even inside CTEs/subqueries
  const forbidden = ['INSERT ', 'UPDATE ', 'DELETE ', 'DROP ', 'ALTER ',
    'TRUNCATE ', 'CREATE ', 'GRANT ', 'REVOKE ', 'COPY ', 'EXECUTE ',
    'PG_SLEEP', 'PG_READ_FILE', 'LO_IMPORT', 'LO_EXPORT'];
  for (const keyword of forbidden) {
    if (normalized.includes(keyword)) {
      return { valid: false, error: `Query must not contain ${keyword.trim()}` };
    }
  }

  return { valid: true };
}
```

Plus the database-level guardrail — all queries run against a **dedicated read-only PostgreSQL role**:

```sql
-- Create a read-only role for the SCADA display app
CREATE ROLE scada_reader LOGIN PASSWORD 'xxx';
GRANT CONNECT ON DATABASE process_data TO scada_reader;
GRANT USAGE ON SCHEMA public TO scada_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO scada_reader;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO scada_reader;

-- Hard query timeout to prevent pg_sleep or runaway queries
ALTER ROLE scada_reader SET statement_timeout = '5s';
```

This layered approach means:
- Viewers can never see or modify queries (they only receive values over WebSocket)
- Designers use a structured builder that cannot produce dangerous SQL
- Admins can write raw SQL, but it's validated + runs on a read-only role with a 5-second timeout
- Even if all application-level checks fail, the database role physically cannot write data
