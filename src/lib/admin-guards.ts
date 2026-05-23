import { eq, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { users } from './db/schema';
import type * as schema from './db/schema';
import type { Role } from './rbac';

export type PatchChange = { role?: Role } | { isActive?: boolean };

export async function wouldRemoveLastAdmin(
  db: NodePgDatabase<typeof schema>,
  targetId: string,
  change: PatchChange,
): Promise<boolean> {
  const [target] = await db
    .select({ role: users.role, isActive: users.isActive })
    .from(users)
    .where(eq(users.id, targetId))
    .limit(1);
  if (!target) return false;
  if (!(target.role === 'admin' && target.isActive)) return false;

  const wouldRemove =
    'role' in change
      ? change.role !== 'admin'
      : 'isActive' in change
        ? change.isActive === false
        : false;
  if (!wouldRemove) return false;

  const result = await db.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n
        FROM scada_app.users
        WHERE role = 'admin' AND is_active = true AND id <> ${targetId}`,
  );
  const n = (result.rows[0] as { n: number }).n;
  return n === 0;
}
