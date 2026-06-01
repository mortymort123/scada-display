import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import next from 'next';
import { Server } from 'socket.io';
import { getToken } from 'next-auth/jwt';
import { eq, inArray } from 'drizzle-orm';
import { loadEnv, env } from './src/lib/env';
import { logger, withCorrelationId } from './src/lib/logger';
import { getDb } from './src/lib/db/client';
import { bootstrapDefaultAdmin } from './src/lib/db/bootstrap';
import { BatchDbPoller, type TagBindingRow } from './src/lib/batch-db-poller';
import { tags as tagsTable, tagBindings, displays } from './src/lib/db/schema';
import { buildHistoryQuery, validateIdentifier, type TimeWindow } from './src/lib/history-query';
import { dataSourceManager } from './src/lib/data-source-manager';

async function main() {
  loadEnv();
  const e = env();
  await bootstrapDefaultAdmin(getDb());

  const app = next({ dev: e.NODE_ENV !== 'production' });
  await app.prepare();
  const handle = app.getRequestHandler();
  const http = createServer((req, res) => {
    const incoming = req.headers['x-correlation-id'];
    const cid = (Array.isArray(incoming) ? incoming[0] : incoming) ?? randomUUID();
    res.setHeader('x-correlation-id', cid);
    withCorrelationId(cid, () => handle(req, res));
  });
  const io = new Server(http, { path: '/api/realtime', cors: { origin: false } });

  io.use(async (socket, nextFn) => {
    const cookieHeader = socket.handshake.headers.cookie ?? '';
    const token = await getToken({
      req: { headers: { cookie: cookieHeader } } as unknown as Request,
      secret: e.NEXTAUTH_SECRET,
    });
    if (!token?.uid) return nextFn(new Error('unauthorized'));
    (socket.data as { userId?: string; role?: string }).userId = token.uid as string;
    (socket.data as { userId?: string; role?: string }).role = token.role as string;
    nextFn();
  });

  const pollers = new Map<string, BatchDbPoller>();
  // viewerIntervals: displayId → Map<socket.id, intervalSeconds>
  const viewerIntervals = new Map<string, Map<string, number>>();

  function effectiveInterval(displayId: string): number {
    const map = viewerIntervals.get(displayId);
    if (!map || map.size === 0) return 10;
    return Math.min(...map.values());
  }

  async function loadBindingsForDisplay(displayId: string): Promise<TagBindingRow[]> {
    const db = getDb();
    const tagRows = await db.select({ id: tagsTable.id }).from(tagsTable).where(eq(tagsTable.displayId, displayId));
    if (!tagRows.length) return [];
    const tagIds = tagRows.map((t) => t.id);
    const bindings = await db.select().from(tagBindings).where(inArray(tagBindings.tagId, tagIds));
    return bindings.map((b) => ({
      tagId: b.tagId,
      dataSourceId: b.dataSourceId,
      queryMode: (b.queryMode ?? 'builder') as 'builder' | 'raw',
      queryBuilder: b.queryBuilder as TagBindingRow['queryBuilder'],
      queryText: b.queryText ?? null,
      transform: b.transform as { expression: string } | null,
    }));
  }

  io.on('connection', (socket) => {
    const userId = (socket.data as { userId: string; role: string }).userId;
    const role = (socket.data as { userId: string; role: string }).role;
    logger.debug({ sid: socket.id, userId }, 'socket connected');

    function cleanupDisplay(displayId: string) {
      const remaining = io.sockets.adapter.rooms.get(displayId)?.size ?? 0;
      if (remaining === 0) {
        pollers.get(displayId)?.stop();
        pollers.delete(displayId);
        viewerIntervals.delete(displayId);
      } else {
        viewerIntervals.get(displayId)?.delete(socket.id);
        const poller = pollers.get(displayId);
        if (poller) poller.setInterval(effectiveInterval(displayId));
      }
    }

    socket.on('subscribe', async ({ displayId }: { displayId: string }) => {
      if (!displayId) return;

      let display: { id: string; refreshInterval: number } | undefined;
      try {
        const db = getDb();
        const [row] = await db
          .select({ id: displays.id, refreshInterval: displays.refreshInterval })
          .from(displays)
          .where(eq(displays.id, displayId))
          .limit(1);
        if (!row) return socket.emit('error', { message: 'display not found' });
        display = row;

        // TODO(DD15/Phase 13): display_access ACL check goes here once the
        // display_access table is introduced. For now, any authenticated user
        // (enforced by io.use middleware) can subscribe to any display.
        void role;
      } catch (err) {
        logger.error({ err }, 'ACL check failed');
        return;
      }

      socket.join(displayId);
      (socket.data as { subscribedDisplayId?: string }).subscribedDisplayId = displayId;
      logger.debug({ sid: socket.id, displayId }, 'subscribed');

      // Register viewer's interval preference (use display default)
      if (!viewerIntervals.has(displayId)) viewerIntervals.set(displayId, new Map());
      viewerIntervals.get(displayId)!.set(socket.id, display.refreshInterval);

      try {
        const bindings = await loadBindingsForDisplay(displayId);
        if (bindings.length) {
          if (!pollers.has(displayId)) {
            const poller = new BatchDbPoller((update) => {
              io.to(displayId).emit('tag_update', update);
            });
            await poller.startForDisplay(bindings, effectiveInterval(displayId));
            pollers.set(displayId, poller);
          } else {
            pollers.get(displayId)!.setInterval(effectiveInterval(displayId));
          }
          const tagIds = bindings.map((b) => b.tagId);
          const batch = pollers.get(displayId)!.getBatchUpdate(tagIds);
          if (batch.length) socket.emit('batch_update', { updates: batch });
        }
      } catch (err) {
        logger.error({ err, displayId }, 'subscribe failed');
        socket.emit('error', { message: 'subscribe failed' });
      }
    });

    socket.on('unsubscribe', ({ displayId }: { displayId: string }) => {
      // Only process if this socket is actually in the room
      if (!socket.rooms.has(displayId)) return;
      socket.leave(displayId);
      (socket.data as { subscribedDisplayId?: string }).subscribedDisplayId = undefined;
      cleanupDisplay(displayId);
      logger.debug({ sid: socket.id, displayId }, 'unsubscribed');
    });

    socket.on('setRefreshInterval', ({ displayId, interval }: { displayId: string; interval: number }) => {
      if ((socket.data as { subscribedDisplayId?: string }).subscribedDisplayId !== displayId) return;
      if (!displayId || typeof interval !== 'number') return;
      const map = viewerIntervals.get(displayId);
      if (!map) return;
      if (interval === 0) {
        map.delete(socket.id);
      } else {
        const clamped = Math.max(1, Math.min(3600, interval));
        map.set(socket.id, clamped);
      }
      const poller = pollers.get(displayId);
      if (poller && map.size > 0) poller.setInterval(effectiveInterval(displayId));
      else if (poller && map.size === 0) poller.setInterval(effectiveInterval(displayId));
    });

    socket.on('refreshNow', ({ displayId }: { displayId: string }) => {
      if ((socket.data as { subscribedDisplayId?: string }).subscribedDisplayId !== displayId) return;
      if (!displayId) return;
      const poller = pollers.get(displayId);
      if (poller) void poller.pollNow();
    });

    socket.on('open_detail', async ({ tagId, window: win }: { tagId: string; window: string }) => {
      const subscribedDisplayId = (socket.data as { subscribedDisplayId?: string }).subscribedDisplayId;
      if (!subscribedDisplayId) {
        socket.emit('detail_error', { tagId, error: 'not_subscribed' });
        return;
      }

      try {
        const db = getDb();

        // Verify tagId belongs to the subscribed display (authorization check)
        const tagRows = await db
          .select({ displayId: tagsTable.displayId })
          .from(tagsTable)
          .where(eq(tagsTable.id, tagId))
          .limit(1);

        const tag = tagRows[0];
        if (!tag || tag.displayId !== subscribedDisplayId) {
          socket.emit('detail_error', { tagId, error: 'not_found' });
          return;
        }

        // Validate window value
        const VALID_WINDOWS: TimeWindow[] = ['1h', '6h', '24h', '7d', '30d'];
        if (!VALID_WINDOWS.includes(win as TimeWindow)) {
          socket.emit('detail_error', { tagId, error: 'invalid_window' });
          return;
        }

        // Load binding
        const bindingRows = await db
          .select()
          .from(tagBindings)
          .where(eq(tagBindings.tagId, tagId))
          .limit(1);

        const binding = bindingRows[0];
        if (!binding?.queryBuilder) {
          socket.emit('detail_error', { tagId, error: 'no_binding' });
          return;
        }

        const qb = binding.queryBuilder as {
          table: string;
          valueColumn: string;
          timeColumn: string;
          filterColumn: string;
          filterValue: string;
        };

        // Safety check identifiers before building query
        try {
          validateIdentifier(qb.table);
          validateIdentifier(qb.valueColumn);
          validateIdentifier(qb.timeColumn);
          validateIdentifier(qb.filterColumn);
        } catch (err) {
          logger.error({ err, tagId }, 'invalid identifier in queryBuilder');
          socket.emit('detail_error', { tagId, error: 'invalid_binding' });
          return;
        }

        const query = buildHistoryQuery({ ...qb, window: win as TimeWindow });
        const pool = await dataSourceManager.getPool(binding.dataSourceId);
        const client = await pool.connect();
        try {
          await client.query('BEGIN READ ONLY');
          await client.query("SET LOCAL statement_timeout = '5s'");
          const result = await client.query(query.text, query.values);
          await client.query('ROLLBACK');

          const row = result.rows[0] ?? { data: null, stats: null };
          socket.emit('detail_history', {
            tagId,
            data: row.data ?? [],
            stats: row.stats,
          });
        } finally {
          client.release();
        }
      } catch (err) {
        logger.error({ err, tagId }, 'open_detail failed');
        socket.emit('detail_error', { tagId, error: 'query_failed' });
      }
    });

    socket.on('close_detail', ({ tagId }: { tagId: string }) => {
      // No-op in Phase 7. Phase 7.5 will use this to unsubscribe NOTIFY listeners.
      logger.debug({ tagId, sid: socket.id }, 'detail panel closed');
    });

    socket.on('disconnect', () => {
      const displayId = (socket.data as { subscribedDisplayId?: string }).subscribedDisplayId;
      if (displayId) {
        // socket.leave is called automatically by Socket.io on disconnect,
        // but rooms.get() may still include this socket at this point.
        // Use the 'disconnecting' event instead for accurate room size.
        // Since we're in 'disconnect', the socket has already left all rooms,
        // so rooms.get(displayId)?.size correctly reflects remaining clients.
        cleanupDisplay(displayId);
      }
      logger.debug({ sid: socket.id }, 'socket disconnected');
    });
  });

  http.listen(e.PORT, () => logger.info({ port: e.PORT }, 'scada-display listening'));
}

process.on('unhandledRejection', (err) => {
  logger.error({ err }, 'unhandledRejection');
  process.exit(1);
});
process.on('uncaughtException', (err) => {
  logger.error({ err }, 'uncaughtException');
  process.exit(1);
});

main().catch((err) => {
  logger.error({ err: err.message, stack: err.stack }, 'startup failed');
  process.exit(1);
});
