# Conditional Visibility Rules — Design Spec

**Date:** 2026-05-23
**Status:** Approved
**Resolves:** Open Question 16 (decisions.md)
**Phase:** Implement during Phase 3 (Tag Placement + Basic Data Binding)

---

## Summary

Tags on a SCADA display can be configured to show only when a runtime condition is true. A "VFD Fault Code" tag is noise during normal operation but critical during a fault — hiding it by default and surfacing it only when needed directly implements the ISA-101 principle of suppressing non-actionable information. Rules are authored by designers using a dropdown condition builder, evaluated entirely on the client using the live value cache, and stored as JSONB on the `tags` row alongside the existing `thresholds` column.

---

## Scope

**In scope:**
- Single or multiple flat conditions joined by AND
- Conditions may reference any other tag on the same display, or the tag's own value (`self`)
- Conditions may check the `value` or `quality` field of the source tag
- Structured dropdown UI for authoring rules (no free-form expressions)
- Fail-open behavior when source data is unavailable
- Ghost rendering in edit mode so hidden tags remain selectable

**Out of scope (v1):**
- OR logic or nested condition groups
- Cross-display tag references
- Time/schedule-based conditions
- Server-side evaluation or `visible` flag in WebSocket messages

---

## Data Model

### Schema change

```sql
ALTER TABLE scada_app.tags
ADD COLUMN visibility_rule JSONB;
-- null = always visible (default; no rule applied)
```

### Rule structure

```json
{
  "conditions": [
    { "source": "VFD-AHU-01", "field": "value",   "op": "==", "literal": "Fault" },
    { "source": "self",        "field": "value",   "op": ">",  "literal": 80 }
  ],
  "logic": "AND"
}
```

**Field definitions:**

| Field | Type | Values |
|---|---|---|
| `source` | string | A tag label from the same display, or `"self"` |
| `field` | string | `"value"` or `"quality"` |
| `op` | string | `"=="`, `"!="`, `">"`, `"<"`, `">="`, `"<="` |
| `literal` | any | String, number, or boolean |
| `logic` | string | `"AND"` (only value supported in v1) |

**Quality literals** (used when `field == "quality"`): `"good"`, `"stale"`, `"error"`.

**Numeric operators** (`>`, `<`, `>=`, `<=`) are only meaningful when `field == "value"` and the source value is numeric. The UI enforces this by disabling these operators when the source tag's `display_type` is `status`.

`visibility_rule: null` means always visible — the default for all existing and new tags. Removing all conditions resets the column to `null`.

### Published snapshot

`visibility_rule` is part of the full tag config frozen into `displays.published_snapshot` at publish time. Viewers always evaluate against the published rule. Live designer edits do not affect viewers until the next publish. No special snapshot handling required beyond what already exists.

---

## Client-Side Evaluation

Tags are evaluated client-side using the local value cache, which is already populated by WebSocket `batch_update` on connect and `tag_update` messages on change. No new data or server changes are required.

```ts
type TagValue = { value: any; timestamp: number; quality: 'good' | 'stale' | 'error' };
type VisibilityCondition = {
  source: string;
  field: 'value' | 'quality';
  op: '==' | '!=' | '>' | '<' | '>=' | '<=';
  literal: any;
};
type VisibilityRule = { conditions: VisibilityCondition[]; logic: 'AND' };

function isTagVisible(
  rule: VisibilityRule | null,
  selfValue: TagValue | undefined,
  tagValuesByLabel: Map<string, TagValue>
): boolean {
  if (!rule || rule.conditions.length === 0) return true;

  return rule.conditions.every(cond => {
    const source = cond.source === 'self'
      ? selfValue
      : tagValuesByLabel.get(cond.source);

    // Fail-open: source not yet received or in non-good quality state → show tag
    if (!source || (source.quality !== 'good' && cond.field !== 'quality')) {
      return true;
    }

    const actual = cond.field === 'quality' ? source.quality : source.value;
    if (actual === undefined) return true; // fail-open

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

### Render integration

```tsx
// tagValuesByLabel: Map<label, TagValue> — built alongside liveValues on every
// WebSocket update, keyed by tag.label rather than tag.id.

{tags.map(tag => {
  const visible = isTagVisible(
    tag.visibility_rule,
    liveValues.get(tag.id),
    tagValuesByLabel
  );

  // Edit mode: render hidden tags as ghosts so they remain selectable
  if (!visible && isEditMode) {
    return (
      <DataTag
        key={tag.id}
        tag={tag}
        value={undefined}
        ghost
        style={{ position: 'absolute', left: `${tag.x}%`, top: `${tag.y}%` }}
      />
    );
  }

  // View mode: fully unmount hidden tags — no DOM node, no lingering subscription
  if (!visible) return null;

  return (
    <DataTag
      key={tag.id}
      tag={tag}
      value={liveValues.get(tag.id)}
      style={{ position: 'absolute', left: `${tag.x}%`, top: `${tag.y}%` }}
    />
  );
})}
```

In **view mode**, hidden tags are fully unmounted (`return null`) — no DOM node, consistent with how layer-bound tags disappear when their layer is toggled off. In **edit mode**, hidden tags render as ghosts via the `ghost` prop (see Edit Mode Ghost Rendering section).

### Re-evaluation cadence

On every `tag_update` or `batch_update` WebSocket message the component re-renders and all visibility rules re-evaluate. With ≤100 tags per display this is O(n) per update and negligible. No dependency graph or memoization needed at this scale.

---

## Designer UI

The visibility rule editor appears in the tag config sidebar below the thresholds section, using the same visual language as threshold row editors.

```
┌──────────────────────────────────────────────────┐
│  Visibility                                       │
│                                                   │
│  Show this tag when ALL conditions are true:      │
│                                                   │
│  ┌──────────────────┬──────────┬─────┬─────────┐  │
│  │ [VFD-AHU-01   ▾] │ [value ▾]│ [==]│ "Fault" │[×]│
│  └──────────────────┴──────────┴─────┴─────────┘  │
│  ┌──────────────────┬──────────┬─────┬─────────┐  │
│  │ [self         ▾] │ [value ▾]│ [> ]│ 80      │[×]│
│  └──────────────────┴──────────┴─────┴─────────┘  │
│                                                   │
│  [+ Add condition]                                │
│                                                   │
│  No rule set → tag is always visible              │
└──────────────────────────────────────────────────┘
```

**Source dropdown** — lists all tags on the current display by label, with `self` pinned at the top. Populated from the live tag list; broken references cannot be authored through the UI.

**Field dropdown** — `value` or `quality`. When `quality` is selected:
- Operator dropdown narrows to `==` and `!=` only.
- Literal input becomes a dropdown: `good` / `stale` / `error`.

**Operator dropdown** — `==`, `!=`, `>`, `<`, `>=`, `<=`. Numeric operators are disabled when the source tag's `display_type` is `status`.

**Literal input** — free text. Coerced to number if the input parses as one; otherwise treated as string. No quotes required.

**Live preview** — while the sidebar is open, the tag on the canvas responds immediately to rule changes using the current live values. The designer sees the rule take effect in real time before saving.

**Clearing a rule** — removing all conditions sets `visibility_rule` to `null`. No separate enable/disable toggle.

---

## Edit Mode Ghost Rendering

In edit mode, tags with a `visibility_rule` that currently evaluates to `false` are not fully hidden. They render as a ghost: 40% opacity, dashed border, no live value shown. This prevents the designer from losing access to tags that are currently hidden due to their own rule.

Clicking a ghost opens its config sidebar normally. The ghost is only visible in edit mode — in view mode, hidden tags are fully absent.

---

## Edge Cases

### Label rename
`visibility_rule.conditions[].source` stores the tag label string, not the UUID. If a designer renames a source tag, any rules referencing that label break silently.

Mitigation:
1. On tag label save, scan all `visibility_rule` JSONB on the same display and update matching `source` strings in the same transaction.
2. At evaluation time, if `tagValuesByLabel.get(source)` returns `undefined`, fail-open (show). Broken references never hide information.

### Self-referencing
`source: "self"` uses the tag's own value — safe, no circular dependency. Tags reference values, not visibility state, so circular visibility loops cannot occur.

### Operator type mismatch
If a numeric operator (`>`, `<`, `>=`, `<=`) is used against a string value, `Number(actual)` returns `NaN` and all comparisons return `false`. The rule condition returns `true` (fail-open). The UI prevents this by disabling numeric operators for status-typed tags.

### All conditions removed
`visibility_rule` is set to `null`. The tag is always visible. Equivalent to no rule being configured.

---

## ISA-101 Alignment

Conditional visibility directly implements ISA-101's information hierarchy principle: suppress non-actionable information during normal operation, surface it only when relevant. Examples:

- A "Fault Code" tag hidden during normal operation, shown only when `status == "Fault"`
- A "High Temp Warning" annotation shown only when `supply_temp.value > 85`
- A "Comms Error" tag shown only when `plc_heartbeat.quality == "stale"`

Fail-open behavior (`show` when data is uncertain) satisfies the ISA-101 corollary: never suppress potentially critical information due to a data gap. When uncertain, err on the side of visibility.

---

## Audit Trail

Visibility rule changes are captured by the existing audit middleware under the `tag.update` action. The `details` JSONB diff captures before/after `visibility_rule` values. No new audit action type is required.

---

## Open Questions Resolved

**Q16. Should tags support conditional visibility rules?**
**Yes.** Inline JSONB on `tags`, client-side evaluation, dropdown condition builder, fail-open on stale/error, ghost rendering in edit mode. Implement during Phase 3.
