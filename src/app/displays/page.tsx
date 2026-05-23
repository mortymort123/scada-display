import { auth } from '@/lib/auth';
import AppShell from '@/components/AppShell';

export default async function DisplaysPage() {
  const session = await auth();
  if (!session?.user) return null; // middleware redirects, but TypeScript safety
  return (
    <AppShell user={{ name: session.user.name ?? '', role: session.user.role }}>
      <h1 className="text-xl font-semibold">Displays</h1>
      <p className="mt-2 text-gray-600">
        No displays yet. Display CRUD ships in Phase 2.
      </p>
    </AppShell>
  );
}
