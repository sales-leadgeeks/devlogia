import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

import { ACTIONS, grantScope, type Role } from "@/lib/rbac";

const ROLES: Role[] = ["superadmin", "admin", "tenantAdmin", "editor", "writer", "viewer"];
const MARKS = { any: "✓", own: "own", none: "" } as const;

const row = (cells: readonly string[]) => `| ${cells.join(" | ")} |`;
const table = [
  row(["Action", ...ROLES.map((role) => `\`${role}\``)]),
  row(["---", ...ROLES.map(() => "---")]),
  ...ACTIONS.map((action) => row([`\`${action}\``, ...ROLES.map((role) => MARKS[grantScope({ id: "x", role }, action)])])),
].join("\n");

it("the table in docs/AUTHORIZATION.md is the one in the code", () => {
  const text = readFileSync(path.resolve(__dirname, "../../docs/AUTHORIZATION.md"), "utf8");
  const [, written] = /<!-- permissions:[^>]*-->\n([\s\S]*?)<!-- \/permissions -->/.exec(text) ?? [];
  expect(written?.trim(), `Copy this into docs/AUTHORIZATION.md:\n\n${table}\n`).toBe(table);
});
