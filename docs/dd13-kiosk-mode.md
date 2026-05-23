### Deep Dive 13: Kiosk Mode

Kiosk mode is for wall-mounted displays in control rooms — a fundamentally different use case than interactive workstations.

**Behavior:**

- **Chromeless:** No toolbar, sidebar, layer panel, breadcrumbs. Display fills entire screen.
- **Auto-fullscreen:** Requests Fullscreen API on load; renders edge-to-edge if denied.
- **Auto-rotate:** Cycles through configured display slugs on timer (15s/30s/60s/120s). Crossfade transition.
- **Cursor auto-hide:** After 5s inactivity. Reappears on input.
- **No login prompt:** Long-lived kiosk service account with non-expiring token.
- **Silent reconnection:** No visible error on disconnect. Subtle "Reconnecting..." after 60s.
- **No click interaction:** Tag clicks disabled. View-only, non-interactive.

**URL format:**

```
https://scada.yourcompany.com/kiosk?token=xxx&displays=slug1,slug2,slug3&interval=30&theme=controlRoom
```

**Kiosk service account:** Admin creates a user with `is_kiosk = true` flag, role `viewer`, and a long-lived session token (365 days). Password login disabled for kiosk accounts.
