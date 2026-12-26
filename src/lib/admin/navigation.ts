import { isBetaModuleEnabled, type BetaModule } from "@/lib/feature-flags";
import { grantScope, type Action } from "@/lib/rbac";

type AdminNavEntry = {
  readonly href: string;
  readonly label: string;
  /** The same action the page itself requires, so a visible link always opens. */
  readonly action?: Action;
  readonly module?: BetaModule;
};

export const ADMIN_NAVIGATION: readonly AdminNavEntry[] = [
  { href: "/admin/dashboard", label: "Dashboard" },
  { href: "/admin/posts", label: "Posts", action: "post:view" },
  { href: "/admin/reviews", label: "Reviews", action: "post:submit_review" },
  { href: "/admin/series", label: "Series", action: "series:manage" },
  { href: "/admin/pages", label: "Pages", action: "page:view" },
  { href: "/admin/comments", label: "Comments", action: "comment:view" },
  { href: "/admin/media", label: "Media", action: "media:view" },
  { href: "/admin/topics", label: "Topics", action: "topic:view" },
  { href: "/admin/insights", label: "Insights", action: "insights:view" },
  { href: "/admin/analytics", label: "Analytics", action: "analytics:view" },
  { href: "/admin/federation", label: "Federation", action: "federation:view", module: "federation" },
  { href: "/admin/api-keys", label: "API Keys", action: "api_key:view" },
  { href: "/admin/webhooks", label: "Webhooks", action: "webhook:view" },
  { href: "/admin/users", label: "Users", action: "user:list" },
  { href: "/admin/audit", label: "Audit", action: "audit:view" },
  { href: "/admin/settings", label: "Settings", action: "settings:manage" },
  { href: "/admin/account", label: "Your account" },
];

/** Links the user can actually open: their role holds the action and the beta module is on. */
export function adminNavigationFor(user: Parameters<typeof grantScope>[0]) {
  return ADMIN_NAVIGATION.filter(
    (entry) =>
      (!entry.action || grantScope(user, entry.action) !== "none") &&
      (!entry.module || isBetaModuleEnabled(entry.module)),
  ).map(({ href, label }) => ({ href, label }));
}
