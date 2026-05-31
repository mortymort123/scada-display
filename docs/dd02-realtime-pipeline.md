### Deep Dive 2: Real-Time Data Pipeline (PostgreSQL → Browser)

> **Note:** This pipeline was updated in DD14. The original MQTT-based subscriber has been removed. Tags read exclusively from PostgreSQL. MQTT→DB ingestion is handled by a separate upstream service outside this application.

The data flow is:

```
PostgreSQL → DB Poller / LISTEN-NOTIFY → In-memory value cache → WebSocket → Browser
```

**Two polling modes:**

Tags with `poll_interval > 0` use **timer-based polling** (the default). The `BatchDbPoller` groups tags by `(table, poll_interval)` and fires one batched `DISTINCT ON` query per group per cycle. See DD3 for the batching implementation.

Tags with `poll_interval = 0` use **LISTEN/NOTIFY**. The server subscribes to a PostgreSQL notification channel. When a trigger fires on INSERT, the payload is pushed to the server in real time — typically < 500ms latency from DB write to browser update.

```sql
-- Example trigger on the process data table (set up outside this application)
CREATE OR REPLACE FUNCTION notify_new_reading() RETURNS TRIGGER AS $$
BEGIN
  PERFORM pg_notify('new_reading', json_build_object(
    'table',        TG_TABLE_NAME,
    'filter_value', NEW.sensor_id,
    'value',        NEW.value,
    'ts',           NEW.recorded_at
  )::text);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER sensor_reading_notify
AFTER INSERT ON sensor_readings
FOR EACH ROW EXECUTE FUNCTION notify_new_reading();
```

**Server-side implementation (Phase 3):**

Two classes handle the pipeline in `server.ts`:

- `DataSourceManager` (`src/lib/data-source-manager.ts`) — holds one `pg.Pool` per data source, created lazily on first subscriber, destroyed after 5 min idle. Decrypts `password_enc` at pool creation; plaintext never leaves process memory.
- `BatchDbPoller` (`src/lib/batch-db-poller.ts`) — groups active tags by `(dataSourceId, table, pollInterval)`. One `DISTINCT ON` query per group per cycle. Transforms applied server-side via `mathjs.evaluate()`. Results broadcast via Socket.io rooms keyed by `displayId`.

```ts
// Simplified sketch of the pipeline wired in server.ts
const dataSourceManager = new DataSourceManager();
const batchDbPoller = new BatchDbPoller(dataSourceManager, io);

io.on('connection', (socket) => {
  socket.on('subscribe', async ({ displayId }) => {
    // ACL check, load tags+bindings, start polling, emit batch_update of cache
    await batchDbPoller.startForDisplay(displayId, bindings);
    socket.join(displayId);
  });

  socket.on('unsubscribe', ({ displayId }) => {
    batchDbPoller.stopForDisplay(displayId);
    socket.leave(displayId);
  });
});
```

In-memory value cache (`Map<tagId, { value, timestamp, quality }>`) is held inside `BatchDbPoller`. On new subscriber: `batch_update` is emitted immediately with all cached values so the viewer doesn't wait for the next poll cycle.

**Key design decisions:**

- **Single data source.** No MQTT client, no JSON path extraction, no topic subscription management. The display server is a pure database consumer. Complexity of ingestion lives upstream.
- **In-memory value cache.** The latest value for each active tag is kept in memory. When a new viewer connects they immediately receive a `batch_update` of all current values without waiting for the next poll cycle. This cache is volatile — it's rebuilt from the first poll cycle after a server restart.
- **LISTEN/NOTIFY vs. polling.** LISTEN/NOTIFY gives sub-second latency but requires an `AFTER INSERT` trigger on the process data table. Timer-based polling works for any table with zero setup. Both modes coexist: each `tag_bindings` row specifies its mode via `poll_interval` (0 = NOTIFY, >0 = timer).
- **Read-only DB role.** All queries run as `scada_reader` (SELECT-only, `statement_timeout = 5s`). Even if a query is malformed, it cannot write data or block the database for long. See DD3b for the full query security model.
