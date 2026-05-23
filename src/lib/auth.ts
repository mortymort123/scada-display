import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { eq, and } from 'drizzle-orm';
import { getDb } from './db/client';
import { users } from './db/schema';
import { verifyPassword } from './password';
import { logAudit } from './audit';
import { isRole, type Role } from './rbac';
import { logger } from './logger';
import { loginRateLimiter } from './rate-limit';

export interface AuthorizedUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export async function authorizeCredentials(
  creds: { username?: string; password?: string },
  ip: string | null,
): Promise<AuthorizedUser | null> {
  if (!loginRateLimiter.tryConsume(ip)) {
    logger.warn({ ip }, 'login rate limit exceeded');
    return null;
  }

  const db = getDb();
  const username = String(creds.username ?? '').trim();
  const password = String(creds.password ?? '');

  if (!username || !password) {
    await logAudit({
      db,
      userId: null,
      action: 'login.failure',
      resourceType: 'user',
      resourceId: null,
      details: { username },
      ipAddress: ip,
    });
    return null;
  }

  const [user] = await db
    .select()
    .from(users)
    .where(and(eq(users.username, username), eq(users.isActive, true)))
    .limit(1);

  let ok = false;
  if (user) ok = await verifyPassword(password, user.passwordHash);

  if (!ok || !user || !isRole(user.role)) {
    await logAudit({
      db,
      userId: null,
      action: 'login.failure',
      resourceType: 'user',
      resourceId: null,
      details: { username },
      ipAddress: ip,
    });
    return null;
  }

  await db.update(users).set({ lastLogin: new Date() }).where(eq(users.id, user.id));
  await logAudit({
    db,
    userId: user.id,
    action: 'login.success',
    resourceType: 'user',
    resourceId: user.id,
    details: {},
    ipAddress: ip,
  });

  logger.info({ userId: user.id, username: user.username }, 'login success');
  return {
    id: user.id,
    name: user.displayName ?? user.username,
    email: user.email,
    role: user.role,
  };
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: 'jwt', maxAge: 8 * 60 * 60 },
  pages: { signIn: '/login' },
  trustHost: true,
  providers: [
    Credentials({
      credentials: { username: {}, password: {} },
      async authorize(creds, req) {
        const ip = (req?.headers?.get?.('x-forwarded-for') ?? null) as string | null;
        return authorizeCredentials(creds as { username?: string; password?: string }, ip);
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.uid = (user as AuthorizedUser).id;
        token.role = (user as AuthorizedUser).role;
      }
      return token;
    },
    async session({ session, token }) {
      if (token.uid && token.role && isRole(token.role)) {
        session.user.id = String(token.uid);
        session.user.role = token.role;
      }
      return session;
    },
  },
});
