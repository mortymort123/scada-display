import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { getDb } from '@/lib/db/client';
import { displays, displayLayers } from '@/lib/db/schema';
import { hasRole } from '@/lib/rbac';
import AppShell from '@/components/AppShell';
import DisplayCard from './_components/DisplayCard';
import NewDisplayDialog from './_components/NewDisplayDialog';

export default async function DisplaysPage() {
  const session = await auth();
  if (!session?.user) return null;

  const db = getDb();
  const rows = await db
    .select({
      id: displays.id,
      name: displays.name,
      slug: displays.slug,
      displayGroup: displays.displayGroup,
      sortOrder: displays.sortOrder,
      status: displays.status,
      updatedAt: displays.updatedAt,
    })
    .from(displays)
    .orderBy(displays.displayGroup, displays.sortOrder, displays.name);

  const baseLayers = await db
    .select({ displayId: displayLayers.displayId, id: displayLayers.id })
    .from(displayLayers)
    .where(eq(displayLayers.isBase, true));

  const baseLayerMap = new Map(baseLayers.map((l) => [l.displayId, l.id]));

  const grouped = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = row.displayGroup ?? '';
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(row);
  }

  const sortedGroups = [...grouped.entries()].sort(([a], [b]) => {
    if (a === '' && b !== '') return 1;
    if (a !== '' && b === '') return -1;
    return a.localeCompare(b);
  });

  const isDesigner = hasRole(session.user.role, 'designer');

  return (
    <AppShell user={{ name: session.user.name ?? '', role: session.user.role }}>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Displays</h1>
        {isDesigner && <NewDisplayDialog />}
      </div>

      {rows.length === 0 && (
        <p className="text-gray-500">
          No displays yet.{isDesigner ? ' Click "New Display" to get started.' : ''}
        </p>
      )}

      {sortedGroups.map(([group, items]) => (
        <div key={group} className="mb-8">
          {group && (
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-400">
              {group}
            </h2>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((d) => (
              <DisplayCard
                key={d.id}
                display={{ ...d, baseLayerId: baseLayerMap.get(d.id) ?? null }}
              />
            ))}
          </div>
        </div>
      ))}
    </AppShell>
  );
}
