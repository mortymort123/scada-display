import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { users } from '@/lib/db/schema';
import { desc } from 'drizzle-orm';
import AppShell from '@/components/AppShell';
import CreateUserDialog from './_components/CreateUserDialog';
import UserRow from './_components/UserRow';

export default async function AdminUsersPage() {
  const session = await auth();
  if (!session?.user) return null;
  const rows = await getDb()
    .select({
      id: users.id,
      username: users.username,
      email: users.email,
      role: users.role,
      isActive: users.isActive,
      lastLogin: users.lastLogin,
    })
    .from(users)
    .orderBy(desc(users.createdAt));

  return (
    <AppShell user={{ name: session.user.name ?? '', role: session.user.role }}>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Users</h1>
        <CreateUserDialog />
      </div>
      <table className="w-full border-collapse text-sm">
        <thead className="bg-gray-100 text-left">
          <tr>
            <th className="px-2 py-1">Username</th>
            <th className="px-2 py-1">Email</th>
            <th className="px-2 py-1">Role</th>
            <th className="px-2 py-1">Status</th>
            <th className="px-2 py-1">Last login</th>
            <th className="px-2 py-1"></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((u) => (
            <UserRow
              key={u.id}
              user={{
                id: u.id,
                username: u.username,
                email: u.email,
                role: u.role,
                isActive: u.isActive,
                lastLogin: u.lastLogin ? new Date(u.lastLogin).toISOString() : null,
              }}
            />
          ))}
        </tbody>
      </table>
    </AppShell>
  );
}
