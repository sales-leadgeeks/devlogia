import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";

import { ADMIN_NAVIGATION, adminNavigationFor } from "@/lib/admin/navigation";
import type { Role } from "@/lib/rbac";

const PAGES = path.resolve("src/app/admin/(console)/(overview)");
const entries = ADMIN_NAVIGATION.flatMap(({ entries }) => entries);
/** Reached from another page, not from the navigation. */
const LINKED_ELSEWHERE = ["/admin/account", "/admin/workspaces/[id]"];

const linksOf = (role: Role) =>
  adminNavigationFor({ id: "u1", role, isActive: true }).flatMap(({ items }) => items.map(({ href }) => href));

afterEach(() => vi.unstubAllEnvs());

describe("console navigation", () => {
  test.each(entries)("$href asks for the same permission as its page", ({ href, action }) => {
    const source = readFileSync(path.join(PAGES, href.replace("/admin/", ""), "page.tsx"), "utf8");
    expect(/requirePageAccess\((?:"([^"]+)")?\)/.exec(source)?.[1]).toBe(action);
  });

  test("leads to every overview page", () => {
    const pages = readdirSync(PAGES, { recursive: true, encoding: "utf8" })
      .filter((file) => path.basename(file) === "page.tsx")
      .map((file) => `/admin/${path.dirname(file)}`);
    expect(existsSync(PAGES)).toBe(true);
    expect([...entries.map(({ href }) => href), ...LINKED_ELSEWHERE].sort()).toEqual(pages.sort());
  });

  test("shows people only what they can open", () => {
    vi.stubEnv("BETA_MODULES", "");
    vi.stubEnv("NODE_ENV", "production");
    expect(linksOf("writer")).toEqual(["/admin/dashboard", "/admin/posts", "/admin/reviews", "/admin/comments", "/admin/media", "/admin/feedback"]);
    expect(linksOf("viewer")).toEqual(["/admin/dashboard", "/admin/posts", "/admin/pages", "/admin/analytics"]);
    expect(linksOf("admin")).not.toContain("/admin/users");
    expect(linksOf("superadmin")).toEqual(entries.filter(({ module }) => !module).map(({ href }) => href));
  });

  test("hides everything of a module that is off, and shows it when it is on", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("BETA_MODULES", "federation");
    expect(linksOf("superadmin")).toContain("/admin/federation");
    expect(linksOf("superadmin")).not.toContain("/admin/workspaces");
  });
});
