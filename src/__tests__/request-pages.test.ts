import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const PUBLIC_PAGES = path.resolve(__dirname, "../app/[lang]");

/**
 * Public pages are rendered on the first visit and cached (see app/[lang]/layout.tsx). Next.js does
 * not notice during the build when one of them needs the request, and answers 500 later.
 */
it("public pages that read the request are never cached", () => {
  const offenders = readdirSync(PUBLIC_PAGES, { recursive: true, encoding: "utf8" })
    .filter((file) => /\/?(page|layout)\.tsx$/.test(file))
    .filter((file) => {
      const source = readFileSync(path.join(PUBLIC_PAGES, file), "utf8");
      return /searchParams|next\/headers|requireSession|getCurrentUser|connection\(\)/.test(source) && !source.includes('export const dynamic = "force-dynamic"');
    });
  expect(offenders).toEqual([]);
});
