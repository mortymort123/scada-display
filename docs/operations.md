## Failure Modes and Mitigations
|---|---|---|---|---|
| PostgreSQL is down | All tags show errors | Query catch blocks | Show "query error" on affected tags; retry on next poll interval | Polls and LISTEN/NOTIFY resume when DB is back |
| Next.js server restarts | All viewers disconnect | WebSocket `close` event in browser | Client auto-reconnects; server resumes DB polling; LISTEN/NOTIFY subscriptions reconnect if enabled (poll_interval = 0) | 5–10 second interruption; recovers automatically |
| Slow SQL query (> 5s) | One tag's poller blocks | Query timeout setting | Set `statement_timeout` on the read-only DB role (e.g., 5 seconds) | Timed-out query returns error; next poll retries |
| Diagram image missing/corrupt | Display shows broken background | `onError` on `<img>` | Show placeholder with "Diagram not found" message | Re-upload the diagram |
| Session expired during shift | Operator loses live view | JWT expiry check in middleware | Redirect to login with return URL; auto-redirect back after login | Operator logs in; WebSocket reconnects; live data resumes |
| Designer misconfigures binding | Tag shows wrong data or errors | Audit log tracks who changed what | Roll back binding using audit log `before` snapshot | Admin reviews audit log; designer corrects the binding |

---

## Scalability

### Current Design Limits

This design is intentionally simple and handles the expected load (50 displays, 100 tags each, 20 concurrent viewers) on a single server. The bottlenecks if you grow:

- **WebSocket connections**: Node.js handles thousands of concurrent WebSocket connections. Not a bottleneck until you have hundreds of simultaneous viewers.
- **DB polling**: At 500 tags × 1 query every 5 seconds = 100 queries/sec. PostgreSQL handles this trivially. It becomes a concern at thousands of query-bound tags with short intervals. Batching (one `DISTINCT ON` query per table+interval group) keeps the actual query count much lower.
- **LISTEN/NOTIFY**: A single pg.Client subscription handles all notification channels. Not a bottleneck at the scale this system is designed for.

### If You Need to Scale

- **Multiple servers**: Run multiple Next.js instances behind a load balancer. Use Redis pub/sub as the fan-out layer between the DB poller (which should run on one designated instance) and the WebSocket servers (which run on all instances). Socket.io has a Redis adapter that handles this out of the box.
- **DB query load**: Add a connection pool limit and queue. Or batch queries — if 10 tags all query the same table, combine them into one query.
- **Static assets**: Serve diagram images from S3/MinIO + CDN instead of local filesystem.

But don't build this complexity upfront. Start with a single server and add layers when you hit actual bottlenecks.

---

## Operational Considerations

- **Deployment:** Run as a Docker container (Next.js standalone output). Single `docker-compose` service alongside your existing Postgres and Grafana containers. Use environment variables for DB connection string and upload directory.
- **Monitoring:** Log DB query failures, LISTEN/NOTIFY connection state, and WebSocket connection counts. Expose a `/api/health` endpoint that checks DB connectivity and polling health. If you run Prometheus, expose metrics for active displays, connected viewers, and DB polling latency. Note: LISTEN/NOTIFY disconnection while DB polling remains healthy is a degradation (not a critical failure)—polling continues to deliver data on schedule.
- **Debugging:** Log every tag value update at `debug` level. In production, log only errors and connection events. Add a `/api/debug/display/:id` endpoint (auth-protected) that dumps the current cached values and poll state for all tags on a display.
- **Backup:** The `scada_app` schema is small. Include it in your existing PostgreSQL backup routine. Diagram images should be backed up separately if stored on local disk.

---

## Read-Only PostgreSQL Role (`scada_reader`)

The SCADA display server connects to the process database using `PROCESS_DATABASE_URL`. For production deployments, configure this connection to use a read-only role. The application already enforces `BEGIN READ ONLY` and `statement_timeout` at the session level; the `scada_reader` role adds a second layer at the database level.

Run once, as a database superuser, against your process database:

```sql
CREATE ROLE scada_reader LOGIN PASSWORD 'choose-a-strong-password';
GRANT CONNECT ON DATABASE your_process_db TO scada_reader;
GRANT USAGE ON SCHEMA public TO scada_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO scada_reader;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO scada_reader;
ALTER ROLE scada_reader SET statement_timeout = '5s';
```

Then set `PROCESS_DATABASE_URL` to use `scada_reader` credentials:

```
PROCESS_DATABASE_URL=postgres://scada_reader:choose-a-strong-password@host:5432/your_process_db
```

With this role, even a query that bypasses application-level validation cannot write data — the database will refuse it.

---

## Tech Stack Summary

| Layer | Technology | Reason |
|---|---|---|
| Framework | Next.js 14+ (App Router) | Single deployable for frontend + API + WebSocket server |
| Language | TypeScript | Type safety across the full stack, especially for WebSocket message types and DB schemas |
| ORM / DB client | Prisma or Drizzle ORM | Schema management, migrations, type-safe queries |
| Real-time | Socket.io | WebSocket server with built-in reconnection (exp backoff, jitter), rooms for display fan-out, and polling fallback |
| Transform engine | mathjs (evaluate) | Safe expression evaluator for data transforms; no arbitrary code execution |
| Diagram canvas | DOM-based (React components over `<img>`) | Simple, accessible, sufficient for tag counts < 500 |
| Drag and drop | @dnd-kit/core | Tag placement in edit mode |
| State management | Zustand or React Context | Lightweight; manages live tag values and editor state |
| Image storage | Local filesystem (v1) → S3/MinIO (v2) | Start simple; migrate to object storage if you need CDN or multi-server |
| Styling | Tailwind CSS | Fast iteration for an internal tool |
| Auth | NextAuth.js (Credentials provider) | Self-contained username/password auth; JWT sessions; extensible to LDAP/SSO later |
| Password hashing | bcryptjs | Industry standard; work factor 12 |

---

## Tradeoffs and Alternatives

**DOM-based canvas vs. Canvas/WebGL (e.g., Konva.js, Pixi.js)**
Chose DOM because the tag count is low and tags are interactive React components. Tradeoff: if you later want animated pipe flows or hundreds of tags, you'll need to migrate the rendering layer. Revisit if tag count exceeds 300 per display or you need vector animation.

**Single Next.js process vs. separate API + frontend**
Chose single process for deployment simplicity. An internal tool used by a small team doesn't need the complexity of separate services. Tradeoff: the WebSocket server requires a custom Next.js server (`server.ts`), which opts you out of Vercel deployment. You'll run it in Docker, which is fine for an on-premise/internal setup.

**PostgreSQL for app metadata vs. SQLite / file-based**
Chose PostgreSQL because you already run it. Adding a schema is free. SQLite would be simpler for a truly standalone tool but adds another data store to back up.

---
