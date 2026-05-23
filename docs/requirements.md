## Goals and Non-Goals

### Goals

- Users can upload a system diagram as **SVG (preferred) or raster image** (PNG, JPEG) and it becomes the background canvas of a display
- Displays support **multiple display layers** (base floor plan + HVAC overlay + electrical overlay, etc.) that operators can toggle on/off
- Users can place **data tags** (labels, gauges, indicators) at arbitrary positions on the diagram, bound to specific layers
- Each tag is bound to a data source: a PostgreSQL query (polled on a schedule or via LISTEN/NOTIFY)
- Tags support **data transforms** (math expressions for scaling/unit conversion) and a **configurable unit system**
- Tags update in near-real-time (< 500ms via LISTEN/NOTIFY, configurable poll interval for timer-based queries)
- Tags show a **visual stale indicator** when data stops arriving within the expected interval
- Users can configure thresholds and alarm states per tag (e.g., red when temp > 80°C)
- Clicking a tag opens a **detail panel with built-in sensor history charts** or equipment parameter tables — no external tools needed
- Displays are organized in a **navigable hierarchy** (tree structure + inter-display links) and shareable via URL
- The system is **self-contained** — it does not depend on Grafana or any external visualization tool

### Non-Goals

- This is NOT a full SCADA/DCS with control write-back (no sending commands to PLCs) — see Wishlist for future plans
- No historian — PostgreSQL is your historian; this system reads from it
- No alarm management system — see Wishlist for future plans
- No mobile-first design in v1 (desktop-focused operator view)

---

## Requirements

### Functional Requirements

- **Diagram Management:** Upload, store, and serve diagram files. Support **SVG (preferred)**, PNG, and JPEG. SVGs are sanitized on upload (strip scripts, event handlers, external refs) and rendered inline for future element interactivity. Allow zoom, pan, and fit-to-screen.
- **Multi-Layer Diagrams:** Each display supports multiple stacked display layers (base floor plan + system overlays). Operators toggle layers on/off and adjust opacity. Tags are bound to specific layers and hide when their layer is toggled off. SVG layers with transparent backgrounds composite cleanly over the base.
- **Tag Placement:** Drag-and-drop data tags onto the diagram canvas. Tags snap to position and are repositionable. Each tag has a configurable display type (numeric label, status indicator, mini-gauge, sparkline).
- **Data Binding:** Each tag is bound to a PostgreSQL query with a configured poll interval or LISTEN/NOTIFY mode. The binding configuration is stored per-display. MQTT→DB ingestion is handled by a separate upstream service — the display application reads only from the database.
- **Threshold/Alarm Coloring:** Each tag can have N threshold ranges (e.g., 0–50 green, 50–80 yellow, 80+ red). Visual state changes happen client-side based on the incoming value.
- **Display CRUD:** Create, edit, duplicate, and delete displays. Each display has a name, description, and a unique URL slug.
- **View Mode vs Edit Mode:** Edit mode shows the tag placement/config UI. View mode is a clean, full-screen operator display.
- **Clickable Element Detail Panels:** In view mode, clicking any tag on the diagram opens a slide-out detail panel. The panel content depends on the element type:
  - **Sensor tags** show a historical trend chart (time-series from PostgreSQL), current value, min/max/avg over a selectable time window (1h, 6h, 24h, 7d, 30d), and threshold status.
  - **VFD/equipment tags** show a parameter table with live and configured parameters for the drive (speed, frequency, current, voltage, torque, fault codes, run hours) pulled from DB queries. Parameters are grouped by category (operating, electrical, faults).
  - **Generic tags** show a simple value card with the current reading and a mini sparkline.
- **Element Type System:** Each tag has an `element_type` that determines what the detail panel shows. Built-in types: `sensor`, `vfd`, `motor`, `valve`, `pump`, `generic`. Users can extend with custom types.

### Non-Functional Requirements

- **Latency (MQTT path):** Broker → client display update in < 2 seconds
- **Latency (DB poll path):** Query execution + render < 5 seconds for a display with 50 tags
- **Concurrent viewers:** Support 20 simultaneous viewers per display without degradation
- **Availability:** Best-effort; this is an overlay tool, not a safety-critical system
- **Data consistency:** Eventual consistency is fine — operators see "most recent value," not guaranteed real-time

---

## Capacity Estimation

Assuming a mid-size deployment:

- **Displays:** 10–50 saved displays, each with 10–100 data tags
- **DB poll load:** 50 tags × 1 batched query every 5 seconds = ~10 query groups/sec. Well within any reasonable Postgres instance. Tags using LISTEN/NOTIFY add zero polling overhead.
- **DB queries:** 50 tags × 1 query every 10 seconds = 5 queries/sec to PostgreSQL. Well within any reasonable Postgres instance.
- **WebSocket connections:** 20 concurrent viewers × 1 connection each = 20 persistent connections. Trivial for Node.js.
- **Storage:** Diagram images ~1–10 MB each. 50 displays × 10 MB = 500 MB. Display config (JSON) is negligible.

This is a small system. A single Next.js server handles it. No need for horizontal scaling, caching layers, or message queues beyond what you already have.

---
