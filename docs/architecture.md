## High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                         Browser (Operator)                      │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │              Next.js Frontend (React)                     │   │
│  │  ┌─────────────────┐  ┌──────────────┐  ┌────────────┐  │   │
│  │  │ Diagram          │  │  Tag Editor   │  │  View Mode │  │   │
│  │  │ Canvas           │  │  (drag/drop,  │  │  (live     │  │   │
│  │  │ (DOM-based,      │  │   config      │  │   data)    │  │   │
│  │  │  SVG inline)     │  │   panels)     │  │            │  │   │
│  │  └─────────────────┘  └──────────────┘  └────────────┘  │   │
│  │                         │ WebSocket (Socket.io)           │   │
│  └─────────────────────────┼────────────────────────────────┘   │
└────────────────────────────┼────────────────────────────────────┘
                             │
┌────────────────────────────┼────────────────────────────────────┐
│                    Next.js Backend (Node.js)                     │
│                            │                                     │
│  ┌─────────────────────────┼────────────────────────────────┐   │
│  │              WebSocket Server (Socket.io)                 │   │
│  │   Fans out real-time tag values to connected viewers      │   │
│  └───────────────────────────┬──────────────────────────────┘   │
│                              │                                   │
│  ┌───────────────────────────┴──────────────────────────────┐   │
│  │   DB Poller / LISTEN-NOTIFY Service                       │   │
│  │                                                           │   │
│  │   Runs batched SQL queries at configured intervals.       │   │
│  │   Subscribes to PostgreSQL LISTEN/NOTIFY channels for     │   │
│  │   event-driven, sub-second push (poll_interval = 0).      │   │
│  │   Pushes all results to the WebSocket server.             │   │
│  └───────────────────────────┬──────────────────────────────┘   │
│                              │                                   │
│  ┌───────────────────────────┼──────────────────────────────┐   │
│  │              REST API (Next.js API Routes / tRPC)         │   │
│  │   - Display CRUD + publish workflow                       │   │
│  │   - Tag config CRUD                                       │   │
│  │   - Diagram upload                                        │   │
│  │   - Data source management                                │   │
│  └───────────────────────────┬──────────────────────────────┘   │
└───────────────────────────────┼────────────────────────────────-┘
                                │
                                ▼
                    ┌──────────────────────┐
                    │      PostgreSQL       │
                    │  (process data DB +   │
                    │   scada_app schema)   │
                    └──────────────────────┘
```

**Why these components exist:**

- **Next.js as a single deployable** — Both the frontend React app and the backend API/WebSocket server live in one project. For a team running an internal tool, this massively simplifies deployment. You don't need a separate API server.
- **WebSocket server** — The glue between database data and the browser. Instead of each browser polling the database directly, the backend runs queries and fans results out to all connected viewers.
- **DB Poller / LISTEN-NOTIFY service** — The sole data source. Two modes coexist: (1) **timer-based polling** fires batched `DISTINCT ON` queries on their configured intervals; (2) **LISTEN/NOTIFY** subscribes to PostgreSQL notification channels for sub-second push with no polling. Timer-based is the default; LISTEN/NOTIFY is used for tables with an `AFTER INSERT` trigger. See DD2 and DD3 for implementation details.
- **Single PostgreSQL data source** — Tags read exclusively from the database. MQTT→DB ingestion happens in a separate upstream service outside this application. This keeps the display server simple and gives every tag a history record by default. See DD14 for the full rationale.

---
