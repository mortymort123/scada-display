import { createServer, type Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { getToken } from 'next-auth/jwt';
import type { AddressInfo } from 'node:net';

export async function startSocketServer(
  port = 0,
): Promise<{ http: HttpServer; url: string; close: () => Promise<void> }> {
  const http = createServer();
  const io = new Server(http, { path: '/api/realtime', cors: { origin: false } });
  io.use(async (socket, nextFn) => {
    const cookieHeader = socket.handshake.headers.cookie ?? '';
    const token = await getToken({
      req: { headers: { cookie: cookieHeader } } as unknown as Request,
      secret: process.env.NEXTAUTH_SECRET!,
    });
    if (!token?.uid) return nextFn(new Error('unauthorized'));
    nextFn();
  });
  io.on('connection', (s) => s.on('disconnect', () => {}));
  await new Promise<void>((r) => http.listen(port, r));
  const addr = http.address() as AddressInfo;
  const url = `http://127.0.0.1:${addr.port}`;
  return {
    http,
    url,
    close: async () => {
      io.close();
      await new Promise<void>((r) => http.close(() => r()));
    },
  };
}
