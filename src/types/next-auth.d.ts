import type { DefaultSession } from "next-auth";

import type { Role } from "@/lib/rbac";

declare module "next-auth" {
  interface Session {
    user: Omit<NonNullable<DefaultSession["user"]>, "email"> & {
      id: string;
      email: string;
      role: Role;
      isActive: boolean;
      /** The `UserSession` row behind the cookie. Not set for API keys. */
      sessionId?: string;
    };
  }

  interface User {
    id: string;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    /** The `UserSession` row. */
    sid?: string;
    /** `User.tokenVersion` at sign-in. */
    ver?: number;
    role?: Role;
    isActive?: boolean;
  }
}
