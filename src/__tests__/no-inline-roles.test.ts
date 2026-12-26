import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const SRC = path.resolve(__dirname, "..");
const ALLOWED = [
  // Roles are data here, not decisions: the table itself, and the code that assigns roles.
  "lib/rbac.ts",
  "lib/users/admin.ts",
  "app/api/admin/users/[id]/route.ts",
  "components/admin/UserRoleManager.tsx",
  // "editor" is the name of a tab.
  "components/landing/hero-section.tsx",
];
const ROLE = "(?:superadmin|tenantAdmin|admin|editor|writer|viewer)";
const COMPARISON = new RegExp(`[!=]==?\\s*["']${ROLE}["']|["']${ROLE}["']\\s*[!=]==?|\\[[^\\]]*["']${ROLE}["'][^\\]]*\\]\\.includes\\(`);

/** Permissions are decided in one table. A role name in a condition is a rule nobody can find there. */
it("no handler, page or component decides by role name", () => {
  const offenders = readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !file.includes("__tests__") && !/\.test\.tsx?$/.test(file) && !ALLOWED.includes(file))
    .filter((file) => COMPARISON.test(readFileSync(path.join(SRC, file), "utf8")));
  expect(offenders).toEqual([]);
});
