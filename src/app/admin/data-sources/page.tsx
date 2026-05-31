import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import AppShell from '@/components/AppShell';
import DataSourcesClient from './_components/DataSourcesClient';

export default async function DataSourcesPage() {
  const session = await auth();
  if (!session?.user) return null;
  if (session.user.role !== 'admin') redirect('/displays');

  return (
    <AppShell user={{ name: session.user.name ?? '', role: session.user.role }}>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Data Sources</h1>
      </div>
      <DataSourcesClient />
    </AppShell>
  );
}
