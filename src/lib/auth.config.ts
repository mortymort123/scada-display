import type { NextAuthConfig } from 'next-auth';
import { isRole, type Role } from './rbac';

export interface AuthorizedUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export const authConfig: NextAuthConfig = {
  session: { strategy: 'jwt', maxAge: 8 * 60 * 60 },
  pages: { signIn: '/login' },
  trustHost: true,
  providers: [],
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
        session.user.role = token.role as Role;
      }
      return session;
    },
  },
};
