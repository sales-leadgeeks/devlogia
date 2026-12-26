import { redirect } from "next/navigation";

import type { SessionUser } from "@/lib/api/handler";
import { auth } from "@/lib/auth";
import { grantScope, type Action } from "@/lib/rbac";

/**
 * Server-side gate for admin pages. Signed-out visitors go to the login page, and roles that hold
 * the action for no resource at all go to the dashboard. `scope` tells the page whether to show
 * every record or only the user's own.
 */
export async function requirePageAccess(action?: Action): Promise<{ user: SessionUser; scope: "any" | "own" }> {
  const session = await auth();
  if (!session?.user) {
    redirect("/admin/login");
  }

  const scope = action ? grantScope(session.user, action) : "any";
  if (scope === "none") {
    redirect("/admin/dashboard");
  }
  return { user: session.user, scope };
}
