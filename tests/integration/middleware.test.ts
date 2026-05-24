import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import middleware from '@/middleware';

// Mock the thin auth wrapper so next-auth is never loaded in the test process
vi.mock('@/lib/middleware-auth', () => ({
  auth: vi.fn(),
}));
import { auth } from '@/lib/middleware-auth';

function req(path: string) {
  return new NextRequest(new URL(`http://localhost:3000${path}`));
}

function setSession(session: unknown) {
  (auth as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(session);
}

describe('middleware', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('redirects unauthenticated requests to /login with next param', async () => {
    setSession(null);
    const res = await middleware(req('/displays'));
    expect(res?.status).toBe(307);
    expect(res?.headers.get('location')).toContain('/login?next=%2Fdisplays');
  });

  it('lets /login through unauthenticated', async () => {
    setSession(null);
    const res = await middleware(req('/login'));
    expect(res).toBeUndefined();
  });

  it('lets /api/health through unauthenticated', async () => {
    setSession(null);
    const res = await middleware(req('/api/health'));
    expect(res).toBeUndefined();
  });

  it('redirects viewer trying /admin/users to /displays', async () => {
    setSession({ user: { id: 'u', role: 'viewer' } });
    const res = await middleware(req('/admin/users'));
    expect(res?.status).toBe(307);
    expect(res?.headers.get('location')).toContain('/displays');
  });

  it('returns 403 JSON for designer hitting /api/users', async () => {
    setSession({ user: { id: 'u', role: 'designer' } });
    const res = await middleware(req('/api/users'));
    expect(res?.status).toBe(403);
    expect(res?.headers.get('content-type')).toContain('application/json');
  });

  it('admin passes through /admin/users', async () => {
    setSession({ user: { id: 'u', role: 'admin' } });
    const res = await middleware(req('/admin/users'));
    expect(res).toBeUndefined();
  });

  it('viewer is redirected away from */edit', async () => {
    setSession({ user: { id: 'u', role: 'viewer' } });
    const res = await middleware(req('/displays/x/edit'));
    expect(res?.status).toBe(307);
    expect(res?.headers.get('location')).toContain('/displays/x');
    expect(res?.headers.get('location')).not.toContain('/edit');
  });

  it('designer passes through */edit', async () => {
    setSession({ user: { id: 'u', role: 'designer' } });
    const res = await middleware(req('/displays/x/edit'));
    expect(res).toBeUndefined();
  });

  it('strips absolute URLs from next param', async () => {
    setSession(null);
    const res = await middleware(req('//evil.com'));
    expect(res?.headers.get('location')).not.toContain('evil.com');
  });
});
