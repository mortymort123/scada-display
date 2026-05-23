'use client';
import { signOut } from 'next-auth/react';
import Link from 'next/link';

export default function AppShell({
  user,
  children,
}: {
  user: { name: string; role: 'admin' | 'designer' | 'viewer' };
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-gray-50">
      <header className="flex items-center justify-between border-b bg-white px-4 py-2">
        <div className="font-semibold">SCADA Display</div>
        <nav className="flex items-center gap-4 text-sm">
          <Link href="/displays" className="hover:underline">
            Displays
          </Link>
          {user.role === 'admin' && (
            <Link href="/admin/users" className="hover:underline">
              Admin
            </Link>
          )}
          <span className="rounded bg-gray-100 px-2 py-0.5 text-xs uppercase">{user.role}</span>
          <span>{user.name}</span>
          <button
            onClick={() => signOut({ callbackUrl: '/login' })}
            className="rounded border px-2 py-0.5 hover:bg-gray-100"
          >
            Sign out
          </button>
        </nav>
      </header>
      <main className="p-4">{children}</main>
    </div>
  );
}
