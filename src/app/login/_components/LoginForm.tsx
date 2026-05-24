'use client';

import { useState, useTransition } from 'react';
import { signIn } from 'next-auth/react';
import { useRouter } from 'next/navigation';

function safeNext(raw: string): string {
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/displays';
  return raw;
}

export default function LoginForm({ next, initialError }: { next: string; initialError?: string }) {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>(initialError);
  const [pending, start] = useTransition();

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    start(async () => {
      const res = await signIn('credentials', { username, password, redirect: false });
      if (!res || res.error) {
        setError('Invalid credentials');
        return;
      }
      router.push(safeNext(next));
      router.refresh();
    });
  }

  return (
    <form onSubmit={onSubmit} method="post" className="space-y-3">
      <label className="block text-sm">
        <span className="block mb-1">Username</span>
        <input
          name="username"
          autoComplete="username"
          required
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          className="w-full rounded border px-2 py-1"
        />
      </label>
      <label className="block text-sm">
        <span className="block mb-1">Password</span>
        <input
          type="password"
          name="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full rounded border px-2 py-1"
        />
      </label>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded bg-blue-600 px-3 py-1.5 text-white disabled:opacity-50"
      >
        {pending ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}
