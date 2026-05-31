import { auth } from '@/lib/auth';
import AppShell from '@/components/AppShell';
import DisplayViewer from './DisplayViewer';

export default async function DisplayPage(
  ctx: { params: Promise<{ slug: string }> },
) {
  const session = await auth();
  if (!session?.user) return null;

  const { slug } = await ctx.params;

  return (
    <AppShell
      user={{ name: session.user.name ?? '', role: session.user.role }}
      fullHeight
    >
      <DisplayViewer slug={slug} userRole={session.user.role} />
    </AppShell>
  );
}
