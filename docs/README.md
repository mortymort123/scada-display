# SCADA Display Builder — Design Documentation

**Date:** May 23, 2026
**Status:** Draft
**Total Deep Dives:** 17
**Total Phases:** 13

## How to Use This Documentation

This design document is split into focused sections so you can feed individual files to an AI assistant without hitting context limits. Each file is self-contained — read any file independently, or follow the reading order below for the full picture.

**For AI-assisted development:** Point your AI at the specific file for the feature you're building. For example, when implementing Phase 3 (tag placement), feed it `03-data-model/schema.md` + `05-deep-dives/dd01-diagram-canvas.md` + `08-roadmap/roadmap.md`.

---

## Reading Order

### Foundation (read first)

| # | File | Description | Lines |
|---|------|-------------|-------|
| 0 | [`00-overview/README.md`](00-overview/README.md) | Project context and problem statement | ~14 |
| 1 | [`01-requirements/requirements.md`](01-requirements/requirements.md) | Goals, non-goals, functional/non-functional requirements, capacity estimates | ~65 |
| 2 | [`02-architecture/architecture.md`](02-architecture/architecture.md) | High-level architecture diagram and component rationale | ~60 |
| 3 | [`03-data-model/schema.md`](03-data-model/schema.md) | Full PostgreSQL schema — all tables, relationships, design decisions | ~250 |
| 4 | [`04-api/api-design.md`](04-api/api-design.md) | REST API endpoints (with role annotations) and WebSocket protocol | ~80 |

### Deep Dives (read per-feature)

Each deep dive covers one architectural decision or feature in depth with code examples.

| # | File | Topic | Key Decisions |
|---|------|-------|---------------|
| DD1 | [`05-deep-dives/dd01-diagram-canvas.md`](05-deep-dives/dd01-diagram-canvas.md) | Diagram canvas and tag editor | DOM-based rendering, percentage positions |
| DD2 | [`05-deep-dives/dd02-realtime-pipeline.md`](05-deep-dives/dd02-realtime-pipeline.md) | Real-time data pipeline | Server-side fan-out, in-memory value store |
| DD3 | [`05-deep-dives/dd03-db-polling.md`](05-deep-dives/dd03-db-polling.md) | Batched DB polling | Group by table+interval, DISTINCT ON queries |
| DD3b | [`05-deep-dives/dd03b-query-security.md`](05-deep-dives/dd03b-query-security.md) | Query binding security (Grafana comparison) | Structured builder for designers, raw SQL admin-only |
| DD4 | [`05-deep-dives/dd04-detail-panels.md`](05-deep-dives/dd04-detail-panels.md) | Clickable element detail panels | Sensor history charts, VFD parameter tables |
| DD5 | [`05-deep-dives/dd05-rbac.md`](05-deep-dives/dd05-rbac.md) | Role-based access control | Three roles (viewer/designer/admin), NextAuth.js, audit logging |
| DD6 | [`05-deep-dives/dd06-stale-detection.md`](05-deep-dives/dd06-stale-detection.md) | Stale data detection | max_age auto-calibration, visual indicators |
| DD7 | [`05-deep-dives/dd07-websocket-reconnection.md`](05-deep-dives/dd07-websocket-reconnection.md) | WebSocket reconnection | Socket.io config, batch_update on reconnect |
| DD8 | [`05-deep-dives/dd08-units-transforms.md`](05-deep-dives/dd08-units-transforms.md) | Unit system and data transforms | mathjs expressions, Grafana-style unit registry |
| DD9 | [`05-deep-dives/dd09-navigation-hierarchy.md`](05-deep-dives/dd09-navigation-hierarchy.md) | Display navigation hierarchy | parent_id tree, nav_links, breadcrumbs |
| DD10 | [`05-deep-dives/dd10-svg-diagram-support.md`](05-deep-dives/dd10-svg-diagram-support.md) | SVG and multi-format diagram support | Inline SVG rendering, DOMPurify sanitization |
| DD11 | [`05-deep-dives/dd11-multi-layer-diagrams.md`](05-deep-dives/dd11-multi-layer-diagrams.md) | Multi-layer diagrams | Layer toggle, opacity, layer-bound tags |
| DD12 | [`05-deep-dives/dd12-isa101-theme.md`](05-deep-dives/dd12-isa101-theme.md) | ISA-101 compliant theme | Grayscale-first, control room + office themes |
| DD13 | [`05-deep-dives/dd13-kiosk-mode.md`](05-deep-dives/dd13-kiosk-mode.md) | Kiosk mode | Auto-rotate, chromeless, service account tokens |
| DD14 | [`05-deep-dives/dd14-database-only-architecture.md`](05-deep-dives/dd14-database-only-architecture.md) | Database-only data source (architectural shift) | No MQTT in display server, LISTEN/NOTIFY |
| DD15 | [`05-deep-dives/dd15-publish-workflow-acl.md`](05-deep-dives/dd15-publish-workflow-acl.md) | Publish workflow + per-display access control | Draft/published states, user/group ACL |
| DD16 | [`05-deep-dives/dd16-copy-paste.md`](05-deep-dives/dd16-copy-paste.md) | Copy and paste (Grafana-style) | Tag copy, group copy, display duplication |
| DD17 | [`05-deep-dives/dd17-cloud-security.md`](05-deep-dives/dd17-cloud-security.md) | Cloud VPS security hardening | HTTPS, CSP, rate limiting, account lockout |

### Operations & Decisions

| # | File | Description |
|---|------|-------------|
| 6 | [`06-operations/operations.md`](06-operations/operations.md) | Failure modes table, scalability, monitoring, tech stack, tradeoffs |
| 7 | [`07-decisions/decisions.md`](07-decisions/decisions.md) | All resolved and remaining open questions, clarifying questions, wishlist |
| 8 | [`08-roadmap/roadmap.md`](08-roadmap/roadmap.md) | 13-phase implementation roadmap with deliverables |

---

## Quick Reference: Which Files for Which Phase

| Phase | Files to Feed AI |
|-------|-----------------|
| **P1: Auth + skeleton** | `01-requirements`, `03-data-model/schema.md` (users/sessions tables), `dd05-rbac`, `dd17-cloud-security` |
| **P2: Diagram canvas** | `03-data-model/schema.md` (displays/layers tables), `dd01-diagram-canvas`, `dd10-svg-diagram-support` |
| **P3: Tags + data binding** | `03-data-model/schema.md` (tags/bindings tables), `dd01-diagram-canvas`, `dd14-database-only-architecture`, `04-api` |
| **P4: Units + transforms** | `dd08-units-transforms` |
| **P5: DB queries + builder** | `dd03-db-polling`, `dd03b-query-security`, `dd14-database-only-architecture` |
| **P6: Stale + reconnect** | `dd06-stale-detection`, `dd07-websocket-reconnection` |
| **P7: Sensor history panel** | `dd04-detail-panels` (sensor section) |
| **P8: VFD parameters panel** | `dd04-detail-panels` (VFD section), `03-data-model/schema.md` (element_parameters) |
| **P9: Navigation hierarchy** | `dd09-navigation-hierarchy` |
| **P10: Multi-layer diagrams** | `dd11-multi-layer-diagrams`, `03-data-model/schema.md` (display_layers) |
| **P11: Audit + hardening** | `dd05-rbac` (audit section), `dd17-cloud-security`, `06-operations` |
| **P12: Docker deployment** | `06-operations`, `dd17-cloud-security` |
| **P13: Polish** | `dd12-isa101-theme`, `dd13-kiosk-mode`, `dd15-publish-workflow-acl`, `dd16-copy-paste` |

---

## File Statistics

```
00-overview/README.md                              ~14 lines    Context and problem
01-requirements/requirements.md                    ~65 lines    Goals, requirements
02-architecture/architecture.md                    ~60 lines    System diagram
03-data-model/schema.md                           ~250 lines    All SQL tables
04-api/api-design.md                               ~80 lines    REST + WebSocket
05-deep-dives/dd01-diagram-canvas.md               ~65 lines    Canvas design
05-deep-dives/dd02-realtime-pipeline.md             ~65 lines    MQTT→WS pipeline
05-deep-dives/dd03-db-polling.md                   ~100 lines    Batched polling
05-deep-dives/dd03b-query-security.md              ~130 lines    SQL safety
05-deep-dives/dd04-detail-panels.md                ~320 lines    Sensor + VFD panels
05-deep-dives/dd05-rbac.md                         ~250 lines    Auth + roles
05-deep-dives/dd06-stale-detection.md               ~65 lines    Stale indicators
05-deep-dives/dd07-websocket-reconnection.md       ~105 lines    Socket.io config
05-deep-dives/dd08-units-transforms.md             ~155 lines    Unit system
05-deep-dives/dd09-navigation-hierarchy.md         ~115 lines    Nav tree + links
05-deep-dives/dd10-svg-diagram-support.md           ~80 lines    SVG handling
05-deep-dives/dd11-multi-layer-diagrams.md          ~95 lines    Layer system
05-deep-dives/dd12-isa101-theme.md                  ~75 lines    ISA-101 colors
05-deep-dives/dd13-kiosk-mode.md                    ~25 lines    Kiosk deployment
05-deep-dives/dd14-database-only-architecture.md    ~65 lines    DB-only shift
05-deep-dives/dd15-publish-workflow-acl.md          ~55 lines    Draft/publish + ACL
05-deep-dives/dd16-copy-paste.md                    ~30 lines    Copy/paste
05-deep-dives/dd17-cloud-security.md                ~30 lines    VPS hardening
06-operations/operations.md                         ~78 lines    Failure modes, scaling
07-decisions/decisions.md                          ~325 lines    Open questions, wishlist
08-roadmap/roadmap.md                              ~220 lines    13 phases
                                                  ─────────
Total                                            ~2,635 lines
```
