import { isBetaModuleEnabled, type BetaModule } from "@/lib/feature-flags";
import { grantScope, type Action } from "@/lib/rbac";

type AdminNavEntry = {
  readonly href: string;
  readonly label: string;
  /** The same action the page itself requires, so a visible link always opens. */
  readonly action?: Action;
  readonly module?: BetaModule;
};

type AdminNavGroup = { readonly label: string; readonly entries: readonly AdminNavEntry[] };

export const ADMIN_NAVIGATION: readonly AdminNavGroup[] = [
  {
    label: "Content",
    entries: [
      { href: "/admin/dashboard", label: "Dashboard" },
      { href: "/admin/posts", label: "Posts", action: "post:view" },
      { href: "/admin/reviews", label: "Reviews", action: "post:submit_review" },
      { href: "/admin/series", label: "Series", action: "series:manage" },
      { href: "/admin/pages", label: "Pages", action: "page:view" },
      { href: "/admin/comments", label: "Comments", action: "comment:view" },
      { href: "/admin/media", label: "Media", action: "media:view" },
    ],
  },
  {
    label: "Readers",
    entries: [
      { href: "/admin/analytics", label: "Analytics", action: "analytics:view" },
      { href: "/admin/feedback", label: "Notes", action: "comment:view" },
      { href: "/admin/topics", label: "Topics", action: "topic:view" },
      { href: "/admin/newsletter", label: "Newsletter", action: "newsletter:view" },
    ],
  },
  {
    label: "Site",
    entries: [
      { href: "/admin/users", label: "Users", action: "user:list" },
      { href: "/admin/ai-usage", label: "AI usage", action: "ai:manage" },
      { href: "/admin/audit", label: "Audit", action: "audit:view" },
      { href: "/admin/api-keys", label: "API keys", action: "api_key:view" },
      { href: "/admin/webhooks", label: "Webhooks", action: "webhook:view" },
      { href: "/admin/workspaces", label: "Workspaces", action: "workspace:view", module: "workspaces" },
      { href: "/admin/federation", label: "Federation", action: "federation:view", module: "federation" },
      { href: "/admin/ai/extensions", label: "AI extensions", action: "ai:extensions:view", module: "extensions" },
      { href: "/admin/submissions", label: "Plugin reviews", action: "submission:review", module: "devportal" },
      { href: "/admin/marketplace/revenue", label: "Revenue", action: "billing:view", module: "marketplace" },
      { href: "/admin/system", label: "System", action: "system:view" },
      { href: "/admin/import", label: "Import and export", action: "content:import" },
      { href: "/admin/settings", label: "Settings", action: "settings:manage" },
    ],
  },
];

export type ConsoleNavGroup = {
  readonly label: string;
  readonly items: ReadonlyArray<{ readonly href: string; readonly label: string }>;
};

/** Links the user can actually open: their role holds the action and the beta module is on. */
export function adminNavigationFor(user: Parameters<typeof grantScope>[0]): ConsoleNavGroup[] {
  const canOpen = ({ action, module }: AdminNavEntry) =>
    (!action || grantScope(user, action) !== "none") && (!module || isBetaModuleEnabled(module));
  return ADMIN_NAVIGATION.map(({ label, entries }) => ({
    label,
    items: entries.filter(canOpen).map((entry) => ({ href: entry.href, label: entry.label })),
  })).filter(({ items }) => items.length > 0);
}
