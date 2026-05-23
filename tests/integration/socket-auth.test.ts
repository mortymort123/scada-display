import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { io as ioClient } from 'socket.io-client';
import { encode } from 'next-auth/jwt';
import { startSocketServer } from '../helpers/server';

const SECRET = 'a'.repeat(48);
process.env.NEXTAUTH_SECRET = SECRET;

let ctx: Awaited<ReturnType<typeof startSocketServer>>;

beforeAll(async () => {
  ctx = await startSocketServer();
});
afterAll(async () => {
  await ctx.close();
});

describe('socket auth', () => {
  it('rejects connection without a session cookie', async () => {
    await new Promise<void>((resolve, reject) => {
      const s = ioClient(ctx.url, {
        path: '/api/realtime',
        reconnection: false,
        transports: ['websocket'],
      });
      s.on('connect', () => {
        s.disconnect();
        reject(new Error('should not connect'));
      });
      s.on('connect_error', (err) => {
        expect(err.message).toContain('unauthorized');
        s.disconnect();
        resolve();
      });
    });
  });

  it('accepts connection with a valid NextAuth JWT cookie', async () => {
    const jwt = await encode({
      token: { uid: 'user-1', role: 'viewer' },
      secret: SECRET,
      salt: 'authjs.session-token',
    });
    await new Promise<void>((resolve, reject) => {
      const s = ioClient(ctx.url, {
        path: '/api/realtime',
        reconnection: false,
        transports: ['websocket'],
        extraHeaders: { cookie: `authjs.session-token=${jwt}` },
      });
      s.on('connect', () => {
        s.disconnect();
        resolve();
      });
      s.on('connect_error', (err) => reject(err));
    });
  });
});
