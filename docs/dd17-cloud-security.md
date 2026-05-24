### Deep Dive 17: Cloud VPS Security Hardening

Deployed on internet-facing VPS — every endpoint is attackable.

**Network layer:**
- HTTPS only (Let's Encrypt via Caddy)
- IP allowlisting or VPN (WireGuard/Tailscale) — **strongest single measure**
- Firewall: only ports 443 + 22. PostgreSQL/MQTT NOT internet-accessible
- SSH: key-only, no root, fail2ban

**Application layer:**
- Helmet.js: CSP, HSTS, X-Frame-Options deny, noSniff
- Rate limiting: 10 login attempts/15min, 200 API requests/min/IP
- Account lockout: 5 failed attempts → 30min lock
- Session rotation: new token every hour
- CSRF: NextAuth.js double-submit cookies
- JWT contains only userId + role (no PII)
- Login form uses `method="post"` — prevents credentials appearing in the URL if the form is submitted before React hydration completes (Next.js SSR pre-hydration window)

**Database security:**
- `scada_reader`: SELECT-only, `statement_timeout = 5s`
- `scada_app_user`: CRUD on `scada_app` schema only
- `sslmode=require` on all connections
- PostgreSQL binds to localhost/VPN only

**Secrets:** Environment variables only, `.env` in `.gitignore`, `NEXTAUTH_SECRET` ≥ 32 bytes random.

**Monitoring:** Log all auth attempts, failed requests (401/403), admin actions. Alert on: >10 failed logins/IP, any role change, any user creation, any display deletion.

---
