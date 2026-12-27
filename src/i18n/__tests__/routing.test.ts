import { readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, test } from "vitest";

import { LOCALES } from "@/i18n/config";
import { decideLocale, OTHER_ROOTS } from "@/i18n/routing";
import { RESERVED_SLUGS } from "@/lib/validations/page";

const names = (folder: string) => readdirSync(path.resolve(folder), { withFileTypes: true });

describe("decideLocale", () => {
  test.each([
    ["/", { type: "rewrite", pathname: "/en" }],
    ["/blog/a", { type: "rewrite", pathname: "/en/blog/a" }],
    ["/rss.xml", { type: "rewrite", pathname: "/en/rss.xml" }],
    ["/wp-login.php", { type: "rewrite", pathname: "/en/wp-login.php" }],
    ["/id", { type: "none" }],
    ["/id/blog", { type: "none" }],
    ["/en", { type: "redirect", pathname: "/" }],
    ["/en/blog", { type: "redirect", pathname: "/blog" }],
    ["/id/developers/docs", { type: "redirect", pathname: "/developers/docs" }],
    ["/admin/posts", { type: "none" }],
    ["/api/posts", { type: "none" }],
    ["/administrator", { type: "rewrite", pathname: "/en/administrator" }],
  ])("%s", (pathname, expected) => {
    expect(decideLocale(pathname)).toEqual(expected);
  });
});

test("every folder and file outside the public pages is known, or it could not be opened", () => {
  const routes = names("src/app")
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("["))
    .map(({ name }) => name);
  const files = names("public").map(({ name }) => name);
  expect([...routes, ...files].filter((name) => !OTHER_ROOTS.has(name))).toEqual([]);
});

test("a page from the console cannot take the address of something that exists", () => {
  const pages = names("src/app/[lang]").filter((entry) => entry.isDirectory() && /^[a-z0-9-]+$/.test(entry.name));
  const taken = [...pages.map(({ name }) => name), ...[...OTHER_ROOTS].filter((name) => /^[a-z0-9-]+$/.test(name)), ...LOCALES];
  expect(taken.filter((name) => !RESERVED_SLUGS.includes(name))).toEqual([]);
});
