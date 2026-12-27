import type { NextAuthOptions, Session } from "next-auth";
import { getServerSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { headers } from "next/headers";
import { cache } from "react";
import { z } from "zod";

import { authenticate, LoginError } from "@/lib/account/login";
import { nextAuthOAuthProviders, signInWithOAuth } from "@/lib/account/oauth";
import { createSession, loadSession, SESSION_MAX_AGE_SECONDS, type ClientInfo } from "@/lib/account/sessions";
import { unavailable } from "@/lib/api/errors";
import { recordAuditLog } from "@/lib/audit";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { clientAddress } from "@/lib/ratelimit";
import type { Role } from "@/lib/rbac";
import { resolveHighestRole } from "@/lib/rbac";
import { authSecret } from "@/lib/security/auth-secret";

const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(191)),
  password: z.string().min(1).max(200),
  code: z.string().max(40).optional(),
});

async function readClient(): Promise<ClientInfo> {
  try {
    const list = await headers();
    return { userAgent: list.get("user-agent"), ipAddress: clientAddress(list) };
  } catch {
    return { userAgent: null, ipAddress: null };
  }
}

/**
 * Sessions are signed cookies that point to a `UserSession` row. Each request loads that row with
 * the account, so signing out elsewhere, a new role and a deactivation all take effect at once.
 */
export const authOptions: NextAuthOptions = {
  secret: authSecret(),
  session: {
    strategy: "jwt",
    maxAge: SESSION_MAX_AGE_SECONDS,
  },
  pages: {
    signIn: "/admin/login",
    error: "/admin/login",
  },
  debug: process.env.NEXTAUTH_DEBUG === "true",
  logger: {
    error: (code, metadata) => logger.error({ err: metadata instanceof Error ? metadata : (metadata as { error?: unknown })?.error, code }, "NextAuth reported an error"),
    warn: (code) => logger.warn({ code }, "NextAuth warned"),
    debug: (code, metadata) => logger.info({ code, metadata }, "NextAuth"),
  },
  providers: [
    Credentials({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email", required: true },
        password: { label: "Password", type: "password", required: true },
        code: { label: "Code", type: "text" },
      },
      async authorize(credentials) {
        const result = credentialsSchema.safeParse(credentials ?? {});
        if (!result.success) {
          throw new LoginError("INVALID");
        }
        try {
          return await authenticate({ ...result.data, ipAddress: (await readClient()).ipAddress });
        } catch (error) {
          if (!(error instanceof LoginError)) {
            // NextAuth would put the message into the URL.
            logger.error({ err: error }, "Sign-in failed unexpectedly");
            throw new Error("UNAVAILABLE");
          }
          throw error;
        }
      },
    }),
    ...nextAuthOAuthProviders(),
  ],
  callbacks: {
    async signIn({ user, account, profile }) {
      if (!account || account.type === "credentials") {
        return true;
      }
      const result = await signInWithOAuth(account, profile);
      if ("failure" in result) {
        return `/admin/login?error=${result.failure}`;
      }
      // From here on `user` is our account, not the one at the provider.
      user.id = result.userId;
      return true;
    },
    async jwt({ token, user, account }) {
      if (user) {
        const { sessionId, tokenVersion } = await createSession(user.id, await readClient());
        await recordAuditLog({
          userId: user.id,
          action: "auth:login",
          targetId: user.id,
          meta: { via: account?.provider ?? "credentials" },
        });
        // Nothing the provider sent is kept.
        return { sub: user.id, sid: sessionId, ver: tokenVersion };
      }

      const { sub, sid, ver } = token;
      try {
        const loaded = sub && sid && typeof ver === "number" ? await loadSession({ userId: sub, sessionId: sid, tokenVersion: ver }) : null;
        return loaded
          ? { ...token, email: loaded.email, name: loaded.name, role: loaded.role, isActive: true, isUnknown: false }
          : { ...token, isActive: false, isUnknown: false };
      } catch (error) {
        // NextAuth would take this for "signed out" and delete the cookie.
        logger.error({ err: error }, "A session could not be checked");
        return { ...token, isActive: false, isUnknown: true };
      }
    },
    async session({ session, token }) {
      session.user = {
        id: token.sub ?? "",
        email: token.email ?? "",
        name: token.name || token.email,
        role: token.role ?? "viewer",
        isActive: token.isActive === true,
        sessionId: token.sid,
      };
      session.isUnknown = token.isUnknown === true;
      return session;
    },
  },
  events: {
    async signOut({ token }) {
      if (token?.sid) {
        await prisma.userSession.deleteMany({ where: { id: token.sid } });
      }
    },
  },
};

/** Loads an account for a request that is not backed by a session cookie. Null when deactivated. */
export async function loadActiveUser(id: string): Promise<SessionWithUser["user"] | null> {
  const user = await prisma.user.findUnique({
    where: { id },
    select: { id: true, email: true, name: true, isActive: true, roles: { select: { role: { select: { name: true } } } } },
  });
  if (!user?.isActive) {
    return null;
  }
  return {
    id: user.id,
    email: user.email,
    name: user.name || user.email,
    role: resolveHighestRole(user.roles.map(({ role }) => role.name.toLowerCase())),
    isActive: true,
  };
}

/**
 * The current session, or null when signed out, deactivated or deleted. Loaded once per page. Throws
 * when nobody can tell, because the database does not answer: that is no reason to sign in again.
 */
export const auth = cache(async () => {
  const session = await getServerSession(authOptions);
  if (session?.isUnknown) {
    throw unavailable("The database does not answer at the moment. Try again shortly.");
  }
  return session?.user?.isActive ? session : null;
});

export type SessionWithUser = Session & {
  user: Session["user"] & {
    id: string;
    role: Role;
    isActive: boolean;
  };
};
