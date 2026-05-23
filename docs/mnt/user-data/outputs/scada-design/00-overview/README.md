# SCADA Display Builder — Design Document

**Date:** May 23, 2026  
**Status:** Draft

## Context and Problem Statement

You have an industrial/IoT monitoring stack already running: MQTT brokers and other sources feeding data into PostgreSQL, and Grafana visualizing it in dashboards. What's missing is a **spatial, diagram-centric view** — a SCADA-style display where operators can upload a process diagram (P&ID, floor plan, network topology, etc.) and pin live data points directly onto it so the physical layout of the system is visible at a glance.

Grafana is excellent for time-series charts but weak at spatial visualization. A proper SCADA HMI (like Ignition or WinCC) is expensive and heavyweight. The goal here is a **lightweight, web-based SCADA display builder** using your existing stack — not a full DCS replacement, but a visual layer that turns your PostgreSQL + MQTT data into interactive, diagram-overlaid dashboards.

This design covers the Next.js application architecture, the diagram editor, the database-driven data pipeline, and how it all fits around your existing infrastructure.

---
