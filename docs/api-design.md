## API Design

### REST API (Next.js API Routes or tRPC)

All endpoints except `/api/auth/*` require a valid session token in the `Authorization` header or session cookie. Each endpoint enforces role-based access as shown.

```
Authentication
  POST   /api/auth/login               Login (returns session token + user info)
  POST   /api/auth/logout              Invalidate session
  GET    /api/auth/me                  Current user info + role

User Management (admin only)
  GET    /api/users                    List all users
  POST   /api/users                   Create a user (set role: admin|designer|viewer)
  PATCH  /api/users/:id               Update role ({ role }) or deactivate ({ isActive: false })
  POST   /api/users/:id/reset-password Reset user password (Phase 11)

Displays
  GET    /api/displays                 List all displays .................. viewer+
  POST   /api/displays                 Create a display .................. designer+
                                        Default canvasWidth=1920, canvasHeight=1080 set on creation.
  GET    /api/displays/:slug           Get display with all tags ......... viewer+
  PUT    /api/displays/:id             Update display metadata ........... designer+
                                        Accepts canvasWidth / canvasHeight (int, 100–10000) to resize canvas.
  DELETE /api/displays/:id             Delete display .................... admin only
  POST   /api/displays/:id/publish     Publish current draft to viewers .. designer+
  GET    /api/displays/:id/preview     Preview unpublished draft ......... designer+

Canvas Elements (Phase 2 blank-canvas model)
  GET    /api/displays/:id/elements    Get all elements + connectors ..... viewer+
                                        Returns { elements: [...], connectors: [...] }
  PUT    /api/displays/:id/elements    Full-replace save of canvas state . designer+
                                        Body: { elements: [...], connectors: [...] } (max 500 each)
                                        Runs in a transaction: delete all, re-insert.

Display Uploads (Phase 2 blank-canvas model)
  POST   /api/displays/:id/uploads     Upload image for this display ..... designer+
                                        multipart/form-data, field "file". SVG/PNG/JPEG, max 20 MB.
                                        SVG is sanitized (DOMPurify) at upload time; re-sanitized at serve time.
                                        Returns { uploadId, format, width, height }
  GET    /api/displays/:id/uploads/:uploadId  Serve the uploaded file ... viewer+
                                        SVGs returned as text/plain (inline-safe, re-sanitized).
                                        Raster files returned as image/png or image/jpeg.
  DELETE /api/displays/:id/uploads/:uploadId  Delete upload + file ...... designer+

Display Access Control (admin only)
  GET    /api/displays/:id/access      List access entries for a display
  POST   /api/displays/:id/access      Add access entry (all/user/group)
  DELETE /api/displays/:id/access/:entryId  Remove an access entry

Tags (Phase 3)
  GET    /api/displays/:id/tags        List tags with bindings inlined .... viewer+
  POST   /api/displays/:id/tags        Create a tag ...................... designer+
  PUT    /api/displays/:id/tags        Full-replace tags + bindings ....... designer+
                                        Body: { tags: [...] } (max 500). Delete-then-insert
                                        transaction. Any tag not in payload is deleted.
                                        Primary save path for the grafana-style editor.
  PUT    /api/tags/:id                 Update tag (position, config) ..... designer+
  PUT    /api/tags/:id/binding         Set/update data binding ........... designer+
                                        (Kept but no longer called by the UI — use PUT /api/displays/:id/tags)
  DELETE /api/tags/:id                 Remove a tag ...................... designer+
  POST   /api/tags/test               Test binding with body-supplied config designer+
                                        Body: { dataSourceId, queryBuilder, transform? }
                                        No saved tag required — use before Save.
                                        Returns: { value, timestamp } | { error }
  POST   /api/tags/:id/test           Test saved tag binding ............. designer+
                                        (Legacy — kept but no longer called by UI)

Data Sources (admin only; Phase 3)
  GET    /api/admin/data-sources              List all data sources (password excluded)
  POST   /api/admin/data-sources              Create
                                              Body: { name, host, port, database, schema,
                                                      username, password, sslMode }
  GET    /api/admin/data-sources/:id          Get one (no password)
  PUT    /api/admin/data-sources/:id          Update — omit password to keep existing
  DELETE /api/admin/data-sources/:id          Delete — 400 if any tag_bindings reference it
  POST   /api/admin/data-sources/test         Test credentials before saving (admin only)
                                              Body: { host, port, database, schema,
                                                      username, password, sslMode }
                                              Returns: { ok: true } | { ok: false, error: "..." }
  POST   /api/admin/data-sources/:id/test     Test saved connection
                                              Returns: { ok: true } | { ok: false, error: "..." }

Detail Panels
  GET    /api/tags/:id/history         Sensor history .................... viewer+
                                        Query params: ?window=<preset> | ?from=<ISO>&to=<ISO>
                                        Presets: 1h, 6h, 24h, 7d, 30d (default: 24h)
                                        Custom range: ISO8601 timestamps (mutually exclusive with window)
  GET    /api/tags/:id/parameters      VFD/equipment parameters .......... viewer+
  GET    /api/tags/:id/detail          Generic detail .................... viewer+

Element Parameters
  POST   /api/tags/:id/parameters      Add a parameter ................... designer+
  PUT    /api/tags/:id/parameters/:paramId  Update parameter config ........ designer+
  DELETE /api/tags/:id/parameters/:paramId  Remove a parameter ............. designer+

Diagram Upload (DEPRECATED — use POST /api/displays/:id/uploads instead)
  POST   /api/upload/diagram           Upload diagram image .............. designer+

Audit Log (admin only)
  GET    /api/audit-log                List audit entries (filterable by user, resource, date range)
```

### WebSocket Protocol

The real-time data channel uses a simple JSON protocol over WebSocket (or Socket.io for convenience). The WebSocket connection is authenticated during the handshake — the client sends the session token as a query parameter or in the first message. Unauthenticated connections are rejected. The server attaches the user's role to the connection and uses it to filter what the client can do (viewers cannot receive edit-mode events).

```
Client → Server:
  { "type": "auth", "token": "session-token-here" }          // First message, required
  { "type": "subscribe", "displayId": "uuid-here" }
  { "type": "unsubscribe", "displayId": "uuid-here" }

Server → Client:
  { "type": "tag_update", "tagId": "uuid", "value": 72.3, "timestamp": "..." }
  { "type": "tag_update", "tagId": "uuid", "value": "RUNNING", "timestamp": "..." }
  { "type": "batch_update", "updates": [ { "tagId": "...", "value": ... }, ... ] }
  { "type": "error", "tagId": "uuid", "message": "Query failed: ..." }

  // Detail panel subscriptions (when a tag is clicked open)
  { "type": "param_update", "tagId": "uuid", "paramKey": "output_freq", "value": 48.5, "timestamp": "..." }
  { "type": "param_batch", "tagId": "uuid", "params": { "output_freq": 48.5, "current": 12.3, ... } }

Client → Server:
  { "type": "open_detail", "tagId": "uuid" }    // Start streaming all parameters for this element
  { "type": "close_detail", "tagId": "uuid" }   // Stop streaming parameters (panel closed)
```

When a client subscribes to a display, the server looks up all tag bindings for that display and starts the appropriate DB pollers (timer-based or LISTEN/NOTIFY, per each tag's `poll_interval`). When the last viewer unsubscribes from a display, the server stops polling for that display's tags to avoid unnecessary DB load.

---
