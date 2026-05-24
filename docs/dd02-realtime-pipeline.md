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

**Server-side DB manager:**

```ts
// Simplified — manages both polling and LISTEN/NOTIFY for active displays
class DbManager {
  // Latest value per tag; rebuilt from first poll on server restart
  private tagValues: Map<string, { value: any; timestamp: number; quality: string }> = new Map();

  constructor(
    private pool: Pool,        // scada_reader role — SELECT-only, 5s statement_timeout
    private wsServer: WebSocketServer,
  ) {
    // LISTEN/NOTIFY requires a dedicated pg.Client (cannot use a pool connection)
    this.notifyClient = new Client(process.env.PROCESS_DATABASE_URL);
    this.notifyClient.connect();
    this.notifyClient.query('LISTEN new_reading');
    this.notifyClient.on('notification', this.handleNotify.bind(this));
  }

  // Called when a viewer subscribes to a display
  startForDisplay(displayId: string, bindings: TagBinding[]) {
    for (const binding of bindings) {
      if (binding.pollInterval === 0) {
        this.registerNotifyTag(binding); // Route NOTIFY payloads to this tag
      } else {
        this.batchPoller.addTag(binding); // Add to the appropriate poll group
      }
    }

    // Immediately send current cached values so the viewer doesn't wait
    const batch = this.buildBatchUpdate(bindings.map(b => b.tagId));
    this.wsServer.sendBatchUpdate(displayId, batch);
  }

  private handleNotify(msg: Notification) {
    const payload = JSON.parse(msg.payload);
    const tagId = this.resolveTagFromNotify(payload);
    if (!tagId) return;

    const binding = this.getBinding(tagId);
    let value = payload.value;
    if (binding.transform?.expression && typeof value === 'number') {
      value = evaluateTransform(binding.transform.expression, value);
    }

    this.tagValues.set(tagId, { value, timestamp: Date.now(), quality: 'good' });
    this.wsServer.broadcastTagUpdate(tagId, { value, timestamp: Date.now(), quality: 'good' });
  }
}
```

**Key design decisions:**

- **Single data source.** No MQTT client, no JSON path extraction, no topic subscription management. The display server is a pure database consumer. Complexity of ingestion lives upstream.
- **In-memory value cache.** The latest value for each active tag is kept in memory. When a new viewer connects they immediately receive a `batch_update` of all current values without waiting for the next poll cycle. This cache is volatile — it's rebuilt from the first poll cycle after a server restart.
- **LISTEN/NOTIFY vs. polling.** LISTEN/NOTIFY gives sub-second latency but requires an `AFTER INSERT` trigger on the process data table. Timer-based polling works for any table with zero setup. Both modes coexist: each `tag_bindings` row specifies its mode via `poll_interval` (0 = NOTIFY, >0 = timer).
- **Read-only DB role.** All queries run as `scada_reader` (SELECT-only, `statement_timeout = 5s`). Even if a query is malformed, it cannot write data or block the database for long. See DD3b for the full query security model.
