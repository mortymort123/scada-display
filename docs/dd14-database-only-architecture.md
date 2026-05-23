### Deep Dive 14: Architectural Shift — Database-Only Data Source

**This is the most significant design change in this revision.**

Previously, tags could bind to MQTT topics or PostgreSQL queries. This created a dual data path with different latency, staleness, and history characteristics.

**New architecture: tags read exclusively from the database.**

```
Before:
  MQTT broker ──→ Next.js MQTT subscriber ──→ WebSocket ──→ Browser
  PostgreSQL  ──→ Next.js DB poller        ──→ WebSocket ──→ Browser

After:
  PostgreSQL  ──→ Next.js DB poller ──→ WebSocket ──→ Browser
  (MQTT → DB ingestion is a SEPARATE service in the wishlist)
```

**Why this is better:**

- **Single source of truth.** No "MQTT tag has no history" vs "DB tag has 5s latency." All tags have history.
- **Simpler display server.** No MQTT client, no subscription management, no JSON path extraction, no in-memory value store.
- **Separation of concerns.** Data ingestion (MQTT→DB) is a different problem than data display (DB→screen).
- **Latency is solvable.** PostgreSQL `LISTEN/NOTIFY` makes the poller event-driven — sub-second latency.

**Simplified `tag_bindings` schema (all MQTT fields removed):**

```sql
CREATE TABLE scada_app.tag_bindings (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tag_id          UUID UNIQUE REFERENCES scada_app.tags(id) ON DELETE CASCADE,
    query_mode      VARCHAR(20) DEFAULT 'builder',
    query_builder   JSONB,          -- {"table", "value_column", "time_column", "filter_column", "filter_value"}
    query_text      TEXT,           -- Raw SQL (admin-only)
    query_params    JSONB DEFAULT '[]',
    poll_interval   INT DEFAULT 5,  -- Seconds (0 = LISTEN/NOTIFY mode)
    max_age_seconds INT,            -- null = auto (2× poll_interval)
    transform       JSONB,          -- {"expression": "value * 0.01"}
    unit_config     JSONB DEFAULT '{}',
    created_at      TIMESTAMPTZ DEFAULT now()
);
```

**PostgreSQL LISTEN/NOTIFY for low-latency push:**

```sql
CREATE OR REPLACE FUNCTION notify_new_reading() RETURNS TRIGGER AS $$
BEGIN
  PERFORM pg_notify('new_reading', json_build_object(
    'table', TG_TABLE_NAME, 'sensor_id', NEW.sensor_id,
    'value', NEW.value, 'ts', NEW.recorded_at
  )::text);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER sensor_reading_notify
AFTER INSERT ON sensor_readings
FOR EACH ROW EXECUTE FUNCTION notify_new_reading();
```

Latency: DB write → NOTIFY → server → WebSocket → browser. Typically < 500ms. Timer-based polling remains as fallback for tables without triggers.
