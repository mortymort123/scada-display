import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import next from 'next';
import { Server } from 'socket.io';
import { getToken } from 'next-auth/jwt';
import { loadEnv, env } from './src/lib/env';
import { logger, withCorrelationId } from './src/lib/logger';
import { getDb } from './src/lib/db/client';
import { bootstrapDefaultAdmin } from './src/lib/db/bootstrap';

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

  io.on('connection', (socket) => {
    logger.debug({ sid: socket.id }, 'socket connected');
    socket.on('disconnect', () => logger.debug({ sid: socket.id }, 'socket disconnected'));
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
