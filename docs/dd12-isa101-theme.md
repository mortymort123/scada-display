### Deep Dive 12: ISA-101 Compliant Theme System

The system follows ISA-101 high-performance HMI principles: grayscale-first, color means something is wrong.

**Color philosophy:**

```
NORMAL STATE (90% of screen):
  Background:        Dark gray (#2D2D2D control room) or Light gray (#E8E8E8 office)
  Process lines:     Medium gray (#888888)
  Equipment:         Dark gray outline (#555555), white fill when running, gray fill when stopped
  Tag values:        White text (#E0E0E0) on dark, dark text (#333333) on light
  Labels:            Muted gray (#999999)

ABNORMAL STATE (draws attention):
  Alarm critical:    Red (#DC2626) — requires immediate action
  Alarm warning:     Orange (#EA580C) — requires attention soon
  Alarm advisory:    Yellow (#CA8A04) — information, no immediate action
  Running/active:    Subtle blue (#3B82F6) — not red/green (colorblind accessibility)
  Out of service:    Purple (#7C3AED) — equipment disabled or maintenance mode
  Stale data:        Desaturated yellow (#A08020) with clock icon
```

**ISA-101 rules enforced by the theme:**

- Color is never decorative — every colored element has a meaning
- No red/green for running/stopped (colorblind operators can't distinguish them) — use white/gray instead
- Alarm colors match priority, with shape + text reinforcing color for accessibility
- Animation is only for abnormal conditions (no spinning pumps in normal state)
- Tag values use monospace font (JetBrains Mono) for alignment and scanning
- Font sizes follow hierarchy: alarm text > current values > labels > secondary info

**Theme implementation (CSS custom properties, switchable per user):**

```ts
const THEMES = {
  controlRoom: {
    '--bg-primary': '#1E1E1E',
    '--bg-secondary': '#2D2D2D',
    '--bg-tertiary': '#3A3A3A',
    '--text-primary': '#E0E0E0',
    '--text-secondary': '#999999',
    '--text-muted': '#666666',
    '--process-line': '#888888',
    '--equipment-fill-running': '#FFFFFF',
    '--equipment-fill-stopped': '#555555',
    '--equipment-outline': '#777777',
    '--alarm-critical': '#DC2626',
    '--alarm-warning': '#EA580C',
    '--alarm-advisory': '#CA8A04',
    '--status-active': '#3B82F6',
    '--status-disabled': '#7C3AED',
    '--stale': '#A08020',
  },
  office: {
    '--bg-primary': '#F0F0F0',
    '--bg-secondary': '#E0E0E0',
    '--bg-tertiary': '#D0D0D0',
    '--text-primary': '#1A1A1A',
    '--text-secondary': '#666666',
    '--text-muted': '#999999',
    '--alarm-critical': '#DC2626',  // Same alarm colors in both themes
    '--alarm-warning': '#EA580C',
    '--alarm-advisory': '#CA8A04',
    '--status-active': '#3B82F6',
    '--status-disabled': '#7C3AED',
    '--stale': '#A08020',
  },
};
```

Theme is per-user (stored in preferences, defaults to `controlRoom`). Admin can set system-wide default.
