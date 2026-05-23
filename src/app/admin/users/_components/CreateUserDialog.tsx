'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';

export default function CreateUserDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    username: '',
    email: '',
    password: '',
    role: 'viewer',
    displayName: '',
  });
  const [error, setError] = useState<string | undefined>();
  const [pending, setPending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(undefined);
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (res.status === 409) {
        setError('Username or email already taken');
        return;
      }
      if (res.status === 400) {
        const body = await res.json();
        setError(
          `Invalid: ${Object.keys(body.issues?.fieldErrors ?? {}).join(', ') || 'check inputs'}`,
        );
        return;
      }
      if (!res.ok) {
        setError('Server error');
        return;
      }
      setOpen(false);
      setForm({ username: '', email: '', password: '', role: 'viewer', displayName: '' });
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  if (!open) return <Button onClick={() => setOpen(true)}>Create user</Button>;
  return (
    <form onSubmit={submit} className="grid w-full max-w-md gap-2 rounded border bg-white p-3">
      <h2 className="font-semibold">New user</h2>
      <Input
        placeholder="username"
        value={form.username}
        onChange={(e) => setForm({ ...form, username: e.target.value })}
        required
      />
      <Input
        placeholder="email"
        type="email"
        value={form.email}
        onChange={(e) => setForm({ ...form, email: e.target.value })}
        required
      />
      <Input
        placeholder="display name (optional)"
        value={form.displayName}
        onChange={(e) => setForm({ ...form, displayName: e.target.value })}
      />
      <Input
        placeholder="password (min 8 chars)"
        type="password"
        value={form.password}
        onChange={(e) => setForm({ ...form, password: e.target.value })}
        required
      />
      <select
        className="rounded border px-2 py-1 text-sm"
        value={form.role}
        onChange={(e) => setForm({ ...form, role: e.target.value })}
      >
        <option value="viewer">viewer</option>
        <option value="designer">designer</option>
        <option value="admin">admin</option>
      </select>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? 'Creating…' : 'Create'}
        </Button>
      </div>
    </form>
  );
}
