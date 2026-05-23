'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';

type Role = 'admin' | 'designer' | 'viewer';

export default function UserRow({
  user,
}: {
  user: {
    id: string;
    username: string;
    email: string;
    role: Role;
    isActive: boolean;
    lastLogin: string | null;
  };
}) {
  const router = useRouter();
  const [role, setRole] = useState<Role>(user.role);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function changeRole(next: Role) {
    setPending(true);
    setError(undefined);
    try {
      const res = await fetch(`/api/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ role: next }),
      });
      if (res.status === 409) {
        setError('Cannot remove the last admin');
        setRole(user.role);
        return;
      }
      if (res.status === 400) {
        setError('Cannot change your own role');
        setRole(user.role);
        return;
      }
      if (!res.ok) {
        setError('Server error');
        setRole(user.role);
        return;
      }
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  async function toggleActive() {
    setPending(true);
    setError(undefined);
    try {
      const res = await fetch(`/api/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ isActive: !user.isActive }),
      });
      if (res.status === 409) {
        setError('Cannot remove the last admin');
        return;
      }
      if (res.status === 400) {
        setError('Cannot deactivate yourself');
        return;
      }
      if (!res.ok) {
        setError('Server error');
        return;
      }
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <tr className="border-t">
      <td className="px-2 py-1">{user.username}</td>
      <td className="px-2 py-1 text-gray-600">{user.email}</td>
      <td className="px-2 py-1">
        <select
          value={role}
          onChange={(e) => {
            const v = e.target.value as Role;
            setRole(v);
            changeRole(v);
          }}
          disabled={pending}
          className="rounded border px-1 py-0.5 text-sm"
        >
          <option value="viewer">viewer</option>
          <option value="designer">designer</option>
          <option value="admin">admin</option>
        </select>
      </td>
      <td className="px-2 py-1">{user.isActive ? 'active' : 'inactive'}</td>
      <td className="px-2 py-1 text-xs text-gray-500">{user.lastLogin ?? '—'}</td>
      <td className="px-2 py-1 text-right">
        <Button
          variant={user.isActive ? 'danger' : 'primary'}
          onClick={toggleActive}
          disabled={pending}
        >
          {user.isActive ? 'Deactivate' : 'Reactivate'}
        </Button>
        {error && (
          <p role="alert" className="text-xs text-red-600">
            {error}
          </p>
        )}
      </td>
    </tr>
  );
}
