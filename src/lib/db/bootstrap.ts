import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { hashPassword } from '../password';
import { logger } from '../logger';
import { users } from './schema';
import type * as schema from './schema';

const BOOTSTRAP_LOCK_KEY = 97123_5050n; // arbitrary; documented constant

export async function bootstrapDefaultAdmin(db: NodePgDatabase<typeof schema>): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${BOOTSTRAP_LOCK_KEY})`);
    const [{ count }] = await tx.select({ count: sql<number>`count(*)::int` }).from(users);
    if (count > 0) return;

    const password = process.env.ADMIN_PASSWORD;
    if (!password || password.length < 12) {
      throw new Error('ADMIN_PASSWORD must be set (>=12 chars) on first boot');
    }
    const hash = await hashPassword(password);
    await tx.insert(users).values({
      username: 'admin',
      email: 'admin@local',
      passwordHash: hash,
      role: 'admin',
      displayName: 'Default Admin',
    });
    logger.info({}, 'bootstrap created default admin');
  });
}
