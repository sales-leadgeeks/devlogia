/** Pages under /admin for people who are not signed in. The proxy and the page guards agree on them. */
export const PUBLIC_ADMIN_PAGES = [
  "/admin/login",
  "/admin/forgot-password",
  "/admin/reset-password",
  "/admin/accept-invite",
  "/admin/verify-email",
] as const;

/** Where to go after signing in: a path on this site, never the address of another one. */
export function safeCallbackPath(value: string | null | undefined, fallback = "/admin/dashboard") {
  if (!value) {
    return fallback;
  }
  // NextAuth sends absolute URLs. The host does not matter because only the path is used.
  const path = URL.canParse(value) ? new URL(value).pathname + new URL(value).search : value;
  const isLocal = /^\/(?![/\\])[^\\]*$/.test(path) && !PUBLIC_ADMIN_PAGES.some((page) => path.startsWith(page));
  return isLocal ? path : fallback;
}
