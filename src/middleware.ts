import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/middleware-auth';
import { hasRole, isRole } from '@/lib/rbac';

const PUBLIC_PREFIXES = ['/login', '/api/auth', '/api/health', '/_next', '/favicon'];

function isPublic(pathname: string): boolean {
  return PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

function safeNext(raw: string | null | undefined): string {
  if (!raw) return '/displays';
  if (!raw.startsWith('/')) return '/displays';
  if (raw.startsWith('//')) return '/displays';
  return raw;
}

export default async function middleware(req: NextRequest): Promise<NextResponse | undefined> {
  const { pathname, search } = req.nextUrl;
  if (isPublic(pathname)) return;

  const session = await auth();
  const role = session?.user?.role;

  if (!session?.user || !isRole(role)) {
    const next = encodeURIComponent(safeNext(pathname + (search ?? '')));
    return NextResponse.redirect(new URL(`/login?next=${next}`, req.url));
  }

  const isAdminArea = pathname.startsWith('/admin') || pathname.startsWith('/api/users');

  if (isAdminArea && !hasRole(role, 'admin')) {
    if (pathname.startsWith('/api')) {
      return NextResponse.json({ error: 'admin_required' }, { status: 403 });
    }
    return NextResponse.redirect(new URL('/displays', req.url));
  }

  if (pathname.endsWith('/edit') || pathname.includes('/edit/')) {
    if (!hasRole(role, 'designer')) {
      const stripped = pathname.replace(/\/edit(\/.*)?$/, '$1') || '/displays';
      return NextResponse.redirect(new URL(stripped, req.url));
    }
  }

  return;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
