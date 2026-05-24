### Deep Dive 18: Conditional Visibility Rules

Tags on a SCADA display can be configured to show only when a runtime condition is true. A "VFD Fault Code" tag is noise during normal operation but critical during a fault. Hiding it by default and surfacing it on demand directly implements the ISA-101 principle: suppress non-actionable information, surface it when relevant.

**Design decisions:**

- Rules are stored as JSONB on the `tags` table alongside `thresholds` — same pattern.
- Evaluation is entirely client-side. The client already holds every tag's live `{ value, quality }` from the WebSocket cache. No new server infrastructure.
- Conditions reference other tags on the same display (by label) or `"self"` (the tag's own value).
- Multiple conditions are joined by flat AND. OR and nested groups are deferred.
- Fail-open: if a source tag is unavailable, stale, or in error, the dependent tag is shown. Never hide information due to a data gap.

**Schema change:**

```sql
ALTER TABLE scada_app.tags
ADD COLUMN visibility_rule JSONB;
-- null = always visible (default)
```

**Rule structure:**

```json
{
  "conditions": [
    { "source": "VFD-AHU-01", "field": "value",   "op": "==", "literal": "Fault" },
    { "source": "self",        "field": "value",   "op": ">",  "literal": 80 }
  ],
  "logic": "AND"
}
```

- `source`: tag label from the same display, or `"self"`
- `field`: `"value"` or `"quality"` (quality literals: `"good"`, `"stale"`, `"error"`)
- `op`: `"=="`, `"!="`, `">"`, `"<"`, `">="`, `"<="` — numeric ops only valid when `field == "value"` and value is numeric
- `logic`: `"AND"` only in v1

**Client-side evaluation:**

```ts
function isTagVisible(
  rule: VisibilityRule | null,
  selfValue: TagValue | undefined,
  tagValuesByLabel: Map<string, TagValue>  // keyed by tag.label, built from the WS value cache
): boolean {
  if (!rule || rule.conditions.length === 0) return true;

  return rule.conditions.every(cond => {
    const source = cond.source === 'self'
      ? selfValue
      : tagValuesByLabel.get(cond.source);

    // Fail-open: source missing or non-good quality → show (unless the condition is checking quality itself)
    if (!source || (source.quality !== 'good' && cond.field !== 'quality')) return true;

    const actual = cond.field === 'quality' ? source.quality : source.value;
    if (actual === undefined) return true;

    return evalOp(actual, cond.op, cond.literal);
  });
}

function evalOp(actual: any, op: string, literal: any): boolean {
  switch (op) {
    case '==': return actual == literal;
    case '!=': return actual != literal;
    case '>':  return Number(actual) > Number(literal);
    case '<':  return Number(actual) < Number(literal);
    case '>=': return Number(actual) >= Number(literal);
    case '<=': return Number(actual) <= Number(literal);
    default:   return true; // unknown op → fail-open
  }
}
```

Re-evaluate on every `tag_update` / `batch_update` WebSocket message. At ≤100 tags per display this is O(n) and negligible.

**Render integration:**

```tsx
{tags.map(tag => {
  const visible = isTagVisible(
    tag.visibility_rule,
    liveValues.get(tag.id),
    tagValuesByLabel
  );

  // Edit mode: ghost — hidden tags remain selectable (40% opacity, dashed border, no value)
  if (!visible && isEditMode) {
    return <DataTag key={tag.id} tag={tag} value={undefined} ghost
      style={{ position: 'absolute', left: `${tag.x}%`, top: `${tag.y}%` }} />;
  }

  // View mode: fully unmount — no DOM node, consistent with layer-toggle behavior
  if (!visible) return null;

  return <DataTag key={tag.id} tag={tag} value={liveValues.get(tag.id)}
    style={{ position: 'absolute', left: `${tag.x}%`, top: `${tag.y}%` }} />;
})}
```

**Designer UI (tag config sidebar, below Thresholds):**

```
┌──────────────────────────────────────────────────┐
│  Visibility                                       │
│                                                   │
│  Show this tag when ALL conditions are true:      │
│                                                   │
│  ┌──────────────────┬──────────┬─────┬─────────┐  │
│  │ [VFD-AHU-01   ▾] │ [value ▾]│ [==]│ "Fault" │[×]│
│  └──────────────────┴──────────┴─────┴─────────┘  │
│  [+ Add condition]                                │
│                                                   │
│  No rule set → tag is always visible              │
└──────────────────────────────────────────────────┘
```

- Source dropdown lists all tags on the display by label + `self` at top. No free-form typing → no broken references via UI.
- When `field == "quality"`: operator narrows to `==`/`!=`; literal becomes a `good`/`stale`/`error` dropdown.
- Numeric operators disabled when source tag `display_type` is `status`.
- Canvas updates live as the designer builds the rule, using current live values.

**Edge cases:**

- **Label rename:** On tag label save, scan and update all matching `source` strings in `visibility_rule` JSONB across the same display in the same transaction. At evaluation time, missing `source` → fail-open.
- **Published snapshot:** `visibility_rule` is frozen into `published_snapshot` at publish time. Viewers always evaluate the published rule. No special handling needed.
- **Audit log:** Captured under existing `tag.update` action. The `details` JSONB diff captures before/after `visibility_rule` values.
