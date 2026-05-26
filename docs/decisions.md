## Open Questions — Resolved

1. ~~**Authentication.**~~ Resolved — three-role RBAC system with NextAuth.js. See Deep Dive 5.

2. ~~**Diagram format preference.**~~ Resolved — support both SVG (preferred) and raster images (PNG, JPEG). See Deep Dive 10.

3. ~~**Write-back (future).**~~ Deferred to wishlist. See Wishlist below.

4. ~~**Relationship with Grafana.**~~ Resolved — build own sensor history charts. No Grafana dependency.

5. ~~**Multi-layer diagrams.**~~ Resolved — full multi-layer support with toggle, opacity, and layer-bound tags. See Deep Dive 11.

6. ~~**LDAP / Active Directory integration.**~~ Deferred — evaluate after Phase 1. NextAuth.js provider swap is straightforward.

7. ~~**ISA-101 high-performance HMI.**~~ Resolved — **yes, follow ISA-101 principles.** Grayscale-first design: neutral gray backgrounds, dark gray/white for normal equipment and process lines, color reserved exclusively for abnormal conditions. See Deep Dive 12.

8. ~~**Dark mode for control rooms.**~~ Resolved — **yes, ship with a control-room-optimized dark theme as default.** Dark gray background (not pure black), muted foreground colors. Light theme for office use. ISA-101 grayscale applies to both. See Deep Dive 12.

9. ~~**Kiosk mode.**~~ Resolved — **yes, implement kiosk mode for wall-mounted displays.** Chromeless rendering, auto-rotate, auto-fullscreen, long-lived service account token. See Deep Dive 13.

10. ~~**Mini-historian / data source architecture.**~~ Resolved — **major architectural decision: tags read values and history exclusively from the database.** No MQTT subscriber in the display server. MQTT→DB ingestion is a separate wishlist service. The display app is a pure database consumer. See Deep Dive 14.

11. ~~**Draft vs published displays.**~~ Resolved — **yes, implement a publish workflow.** Designers edit a draft; viewers see the last published version. See Deep Dive 15.

12. ~~**Per-display access control.**~~ Resolved — **yes, add display-level visibility permissions.** Each display can restrict which users or groups can view it. See Deep Dive 15.

13. ~~**Copy and paste.**~~ Resolved — **yes, Grafana-style copy/paste for tags and display duplication.** See Deep Dive 16.

14. ~~**Security for cloud VPS deployment.**~~ Resolved — **design for hostile-network deployment from day one.** HTTPS-only, CSP headers, rate limiting, brute-force protection, VPN or IP allowlisting. See Deep Dive 17.

15. ~~**Canvas library choice.**~~ Resolved — **React Flow (`@xyflow/react` v12).** The original recommendation (DD01) was a DOM-based approach with absolutely-positioned divs over an `<img>` background. During Phase 2 implementation, React Flow was chosen instead: it provides pan/zoom, drag, edge routing, selection, and fit-view for free; custom node types (`BackgroundNode`, `ShapeNode`, `ImageNode`) integrate naturally as React components; and the blank-canvas model (no mandatory background upload) maps cleanly to its node-graph model. Phase 3 tags will be added as a `TagNode` custom type on the same canvas. The `@dnd-kit/core` drag library mentioned in DD01 is not used.

---

## Open Questions — Remaining

These don't block implementation but should be decided before their respective phases.

**15. Should the system support calculated/virtual tags?**

`delta_T = supply_temp - return_temp` and `COP = cooling_kw / compressor_kw` are common in HVAC/BMS. Would need a `source_type = 'calculated'` binding with expression referencing other tag IDs. Decide during Phase 4.

~~**16. Should tags support conditional visibility rules?**~~

Resolved — **yes.** JSONB `visibility_rule` column on `tags`, client-side evaluation using the existing WebSocket value cache, dropdown condition builder in the tag config sidebar, flat AND logic, fail-open on stale/error. Ghost rendering in edit mode keeps hidden tags selectable. See Deep Dive 18.

**17. Should the system support multiple process databases?**

If HVAC data is in one PostgreSQL instance and electrical data is in another, the poller needs multiple connection pools. Decide during Phase 5.

**18. Should designers be able to add static annotations/notes to displays?**

Text labels without data bindings — "Maintenance access: ext. 4521", "Normal range: 18–22°C". Simple to implement as `element_type = 'annotation'`. Decide during Phase 3.

**19. Should tags support "faceplates" for future write-back?**

Design the click interaction now with a compact popup (value + mini trend + grayed-out "Set" button) to establish the UX pattern. Decide during Phase 7.

**20. Should the system support tag templates/presets?**

Designers placing 20 pump tags should not configure thresholds, visibility rules, and unit config from scratch each time. A named template (e.g., "Pump", "VFD", "Temperature Sensor") could preset these fields and be applied when dropping a new tag. Templates would be display-global or system-global. Decide during Phase 3.

**21. Should the system support display-level variables?**

A "AHU Detail" display used for AHU-01 through AHU-12 must currently be duplicated 12 times with only the equipment ID changing. A `display_variables` JSONB field on `displays` with `{{equipment_id}}` substitution in tag labels and query bindings would allow one template to serve many instances. This changes how `published_snapshot` is frozen — variables must be resolved at publish time or kept live. Decide during Phase 5.

**22. Should operators be able to acknowledge stale indicators during planned maintenance?**

When a sensor is intentionally offline (maintenance window), its stale indicator is accurate but noisy. A per-session acknowledgment that silences the stale indicator for a specific tag — without disabling stale detection globally — would reduce fatigue during known downtime. State is ephemeral (React only, not persisted). Decide during Phase 6.

**23. Should tag placement support grid snap and alignment guides?**

Free positioning produces visually inconsistent layouts over time. Configurable grid snap (nearest 0.5% increments of diagram dimensions) and alignment guides (align selected tags to the same X or Y coordinate as a neighbor) are standard in diagram editors and have low implementation cost. Decide during Phase 3.

**24. Should operators be able to bookmark or pin displays?**

On large sites with 50+ displays, operators monitor the same 5–6 displays daily. A per-user bookmark list with quick-access from the sidebar would improve navigation without requiring designers to structure hierarchy around every operator's access pattern. Requires a `user_display_bookmarks` table. Decide during Phase 9.

**25. Should displays support a print or export snapshot?**

Shift-handover reports often include a current-state screenshot with live values visible. A "Print view" or "Export as PNG" option would eliminate the need for manual screenshots and could capture the exact rendered state (tag values, threshold colors, visible layers). Decide during Phase 13.

**26. Should the system support a maintenance mode flag per tag or display?**

During planned downtime, suppressing threshold colorings and stale indicators for a specific tag or display — with a visible "Maintenance" banner replacing normal status — avoids alarm fatigue without disabling monitoring globally. Would need a `maintenance_until` timestamp so the mode expires automatically. Decide during Phase 11.

**27. Should detail panel history queries support custom date-range selection?**

The spec defines five preset windows (1h / 6h / 24h / 7d / 30d). Operators investigating a past incident may need to zoom in on a specific 2-hour window from last Tuesday. A date-range picker alongside the preset buttons would serve incident review without replacing the standard operator flow. Decide during Phase 7.

---

## Clarifying Questions Before Implementation

**A. What does your PostgreSQL process data schema look like?** If all sensors write to `sensor_readings(sensor_id, value, recorded_at)`, the query builder is straightforward. If each device type has a different table schema, the builder needs more flexibility. A `\dt` and `\d sensor_readings` output would make this concrete.

**B. How frequently does your data pipeline write to PostgreSQL?** This determines poll interval vs `LISTEN/NOTIFY`. Writes every 5s → polling is fine. Writes every 100ms → NOTIFY is better.

**C. How many concurrent operators will view displays?** Spec'd for 20. If 50+, need Redis pub/sub for horizontal scaling.

**D. Do you already have a VPN?** If yes, deploy behind it — simplest and most secure option. If no, IP allowlisting + rate limiting + strong auth is the fallback.

**E. Fixed office IPs or various locations?** Fixed → IP allowlist at Nginx. Various → VPN or zero-trust (strong auth + monitoring).

**F. How many separate MQTT brokers and PostgreSQL instances do you run?** One of each keeps the design simple. Multiple requires connection pool management per data source.

---

## Wishlist (Future — Separate Design Required)

- **MQTT→DB ingestion service.** Separate service: subscribe MQTT topics → write to PostgreSQL. Replaces the removed MQTT subscriber. Can be Node.js, Telegraf, or purpose-built.
- **Write-back / command dispatch.** MQTT publish from UI. Needs `operator` role, two-step authorization, command audit. Separate safety review required.
- **Alarm management.** Server-side threshold evaluation, alarm state machine, alarm banner, notification dispatch.
- **Calculated/virtual tags.** Expressions referencing other tags: `delta_T = supply_temp - return_temp`.
- **Mobile-responsive view mode.** Tablet layout, view-only, for field technicians.
- **Real-time collaboration.** Concurrent editing with conflict resolution.
