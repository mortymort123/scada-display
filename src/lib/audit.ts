import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { auditLog } from './db/schema';
import type * as schema from './db/schema';

export type AuditAction =
  | 'login.success'
  | 'login.failure'
  | 'user.create'
  | 'user.role_change'
  | 'user.deactivate';

export interface AuditEntry {
  db: NodePgDatabase<typeof schema>;
  userId: string | null;
  action: AuditAction;
  resourceType: string;
  resourceId: string | null;
  details?: Record<string, unknown>;
  ipAddress?: string | null;
}

export async function logAudit(entry: AuditEntry): Promise<void> {
  await entry.db.insert(auditLog).values({
    userId: entry.userId,
    action: entry.action,
    resourceType: entry.resourceType,
    resourceId: entry.resourceId,
    details: entry.details ?? {},
    ipAddress: entry.ipAddress ?? null,
  });
}
