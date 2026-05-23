### Deep Dive 16: Copy and Paste (Grafana-Style)

**Three levels:**

1. **Copy/paste individual tag:** Ctrl+C tag → Ctrl+V at new position. Deep-copies all config and binding.
2. **Copy/paste tag group:** Drag-select multiple → copy → paste. Relative positions preserved.
3. **Duplicate entire display:** Full copy (diagram, layers, tags, bindings, parameters, nav links). New name/slug. Designer edits the copy.

Clipboard is in-memory React state (Zustand), not OS clipboard. Cross-display paste supported.

#### ID Handling on Paste

When pasting tags (same-display or cross-display), the backend generates new auto-generated IDs for all new tag records; source tag IDs from the clipboard snapshot are discarded and never reused. Associated tag bindings are also duplicated (new binding records created with the same data_source/query configuration), ensuring pasted tags are fully independent database records without ID collisions.
