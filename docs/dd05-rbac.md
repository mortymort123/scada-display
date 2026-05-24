### Deep Dive 5: Role-Based Access Control

Three roles, each a strict superset of the one below it:

```
┌─────────────────────────────────────────────────────────────────────┐
│  admin                                                              │
│  Everything a designer can do, plus:                                │
│  • Create, edit, deactivate users                                   │
│  • Change user roles                                                │
│  • Delete displays (destructive action restricted to admin)         │
│  • View full audit log                                              │
│  • Access /api/debug/* endpoints                                    │
│  • Manage system settings (DB connections, poll intervals)          │
│                                                                     │
│  ┌─────────────────────────────────────────────────────────────┐    │
│  │  designer                                                    │    │
│  │  Everything a viewer can do, plus:                            │    │
│  │  • Create and edit displays (upload diagrams, set metadata)   │    │
│  │  • Place, move, configure, and delete tags on diagrams        │    │
│  │  • Configure data bindings (SQL queries, LISTEN/NOTIFY)        │    │
│  │  • Configure element parameters for VFDs/equipment            │    │
│  │  • Set thresholds and alarm colors                            │    │
│  │  • Create and manage reusable data sources                    │    │
│  │  • Test data source connections                               │    │
│  │  • Switch between edit mode and view mode                     │    │
│  │                                                               │    │
│  │  ┌─────────────────────────────────────────────────────┐      │    │
│  │  │  viewer                                              │      │    │
│  │  │  • View displays in view mode (full-screen operator) │      │    │
│  │  │  • Click tags to open detail panels                  │      │    │
│  │  │  • View sensor history charts                        │      │    │
│  │  │  • View VFD/equipment parameter tables               │      │    │
│  │  │  • Zoom and pan diagrams                             │      │    │
│  │  │  • Toggle display layers on/off                      │      │    │
│  │  │  • Cannot see edit mode UI at all                    │      │    │
│  │  │  • Cannot modify any configuration                   │      │    │
│  │  └─────────────────────────────────────────────────────┘      │    │
│  └─────────────────────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────────────────────┘
```

**Implementation approach: NextAuth.js with Credentials provider + middleware**

NextAuth.js is the standard auth library for Next.js. Using the Credentials provider (username + password against the `users` table) keeps it self-contained — no external identity provider needed, though you can add LDAP/SSO later.

The custom login form (`/login`) must set `method="post"` on the `<form>` element. Next.js server-renders the page before React hydrates; if a user submits the form in that window, the browser falls back to a native form submission. Without `method="post"`, that falls back to GET and appends credentials to the URL.

```ts
// lib/auth.ts — NextAuth configuration
import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import bcrypt from 'bcryptjs';
import { db } from './db';

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [
    Credentials({
      async authorize(credentials) {
        const user = await db.query(
          'SELECT * FROM scada_app.users WHERE username = $1 AND is_active = true',
          [credentials.username]
        );
        if (!user.rows[0]) return null;

        const valid = await bcrypt.compare(credentials.password, user.rows[0].password_hash);
        if (!valid) return null;

        // Update last_login
        await db.query(
          'UPDATE scada_app.users SET last_login = now() WHERE id = $1',
          [user.rows[0].id]
        );

        return {
          id: user.rows[0].id,
          name: user.rows[0].display_name,
          email: user.rows[0].email,
          role: user.rows[0].role,
        };
      },
    }),
  ],
  callbacks: {
    // Attach role to the JWT and session so it's available everywhere
    async jwt({ token, user }) {
      if (user) token.role = user.role;
      return token;
    },
    async session({ session, token }) {
      session.user.role = token.role;
      return session;
    },
  },
});
```

**Middleware — route-level protection:**

Next.js middleware runs before every request. It handles three concerns: redirect unauthenticated users to login, block viewers from edit-mode routes, and block non-admins from admin routes.

```ts
// middleware.ts
import { auth } from './lib/auth';
import { NextResponse } from 'next/server';

const ROLE_HIERARCHY = { admin: 3, designer: 2, viewer: 1 };

function hasRole(userRole: string, requiredRole: string): boolean {
  return (ROLE_HIERARCHY[userRole] || 0) >= (ROLE_HIERARCHY[requiredRole] || 999);
}

export default auth((req) => {
  const { pathname } = req.nextUrl;
  const session = req.auth;

  // Public routes: login page, health check
  if (pathname === '/login' || pathname === '/api/health') return;

  // Redirect to login if not authenticated
  if (!session?.user) {
    return NextResponse.redirect(new URL('/login', req.url));
  }

  const role = session.user.role;

  // Admin-only routes
  if (pathname.startsWith('/admin') || pathname.startsWith('/api/users') ||
      pathname.startsWith('/api/audit-log')) {
    if (!hasRole(role, 'admin')) {
      return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
    }
  }

  // Designer-only API routes (writes)
  if (['POST', 'PUT', 'DELETE'].includes(req.method) &&
      (pathname.startsWith('/api/displays') || pathname.startsWith('/api/tags') ||
       pathname.startsWith('/api/data-sources') || pathname.startsWith('/api/parameters') ||
       pathname.startsWith('/api/upload'))) {
    if (!hasRole(role, 'designer')) {
      return NextResponse.json({ error: 'Designer access required' }, { status: 403 });
    }
  }

  // Edit mode pages
  if (pathname.includes('/edit')) {
    if (!hasRole(role, 'designer')) {
      return NextResponse.redirect(new URL(pathname.replace('/edit', ''), req.url));
    }
  }
});
```

**Frontend role-gating:**

The UI adapts based on the user's role. This isn't security (the middleware handles that) — it's UX. Viewers shouldn't see buttons they can't use.

```tsx
// hooks/useRole.ts
export function useRole() {
  const { data: session } = useSession();
  const role = session?.user?.role || 'viewer';

  return {
    role,
    isAdmin: role === 'admin',
    isDesigner: role === 'admin' || role === 'designer',
    isViewer: true, // Everyone can view
  };
}

// In the display page component
function DisplayPage({ display }) {
  const { isDesigner } = useRole();

  return (
    <div>
      <DisplayToolbar>
        {/* Viewers see only zoom controls and fullscreen toggle */}
        <ZoomControls />
        <FullscreenToggle />

        {/* Designers also see the edit button */}
        {isDesigner && <EditModeToggle />}
      </DisplayToolbar>

      <DiagramCanvas display={display} editable={isDesigner && isEditMode} />
    </div>
  );
}
```

**Audit logging:**

Every mutation by a designer or admin is logged. This is important in SCADA environments — if a sensor stops updating because someone misconfigured a binding, you need to trace who changed it and when.

```ts
// lib/audit.ts
async function logAudit(
  userId: string,
  action: string,
  resourceType: string,
  resourceId: string,
  details: Record<string, any>,
  ipAddress?: string
) {
  await db.query(
    `INSERT INTO scada_app.audit_log
     (user_id, action, resource_type, resource_id, details, ip_address)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [userId, action, resourceType, resourceId, JSON.stringify(details), ipAddress]
  );
}

// Usage in an API route
export async function PUT(req, { params }) {
  const session = await auth();
  const before = await getTag(params.id); // Snapshot before
  const updated = await updateTag(params.id, req.body);

  await logAudit(
    session.user.id,
    'tag.update',
    'tag',
    params.id,
    { before, after: updated },
    req.headers.get('x-forwarded-for')
  );

  return Response.json(updated);
}
```

**Key design decisions for access control:**

**Role-based access plus per-display ACLs.** Global roles (`admin`, `designer`, `viewer`) control what actions a user can take. A separate `display_access` table (see DD15 and schema.md) controls which displays a viewer can see. Designers always see displays they own; admins see everything. For small teams that don't need display isolation, add a single `access_type = 'all'` row to make a display world-visible — the ACL system is additive and can be ignored until needed.

**Soft-delete for users.** Deactivating a user sets `is_active = false` rather than deleting the row. This preserves audit log references and the `created_by`/`updated_by` fields on displays and tags. Deactivated users cannot log in but their history remains.

**No self-service registration.** Admins create all user accounts. This is appropriate for an internal OT tool where you know every operator by name.

**Password policy.** Enforce minimum 8 characters at the API level. bcrypt handles hashing with a work factor of 12. No password complexity rules — length is the only thing that matters for security. If you later integrate LDAP/Active Directory, swap the Credentials provider for an LDAP provider in NextAuth.js — the role system stays the same.

**Session strategy.** JWT stored in an httpOnly cookie. The JWT contains the user ID and role — the middleware reads the role directly from the token without a DB lookup on every request. Token expiry: 8 hours (one shift). After expiry, the operator is redirected to login. For environments where operators shouldn't be interrupted mid-shift, extend to 12 hours or add a sliding window refresh.

**First admin bootstrapping.** On first startup, if no users exist, the app creates a default admin account (username: `admin`, password from the `ADMIN_PASSWORD` environment variable). The admin should change this immediately or create their own admin account and deactivate the default.

---
