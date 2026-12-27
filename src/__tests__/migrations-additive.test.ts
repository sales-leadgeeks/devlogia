import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const MIGRATIONS = path.resolve(__dirname, "../../prisma/migrations");
/** Earlier ones are applied everywhere. One of them removed a column, which made its rollout a race. */
const SINCE = "20261226";

/** Changes of a column that the previous release does not notice. */
const HARMLESS = [
  "ALTER TABLE `AIAuditLog` MODIFY `promptExcerpt` TEXT NOT NULL", // Longer than before.
  "MODIFY `status` ENUM('APPROVED', 'PENDING', 'SPAM') NOT NULL DEFAULT 'PENDING'", // One more value.
];

function breaksOldRelease(sql: string) {
  const text = HARMLESS.reduce((rest, harmless) => rest.replace(harmless, ""), sql.replace(/^--.*$/gm, ""));
  const breaking = text.match(/\bDROP\s+(TABLE|COLUMN)\b|\bRENAME\b|\bCHANGE\s+COLUMN\b|\bMODIFY\b|\bTRUNCATE\b|\bDELETE\s+FROM\b/gi) ?? [];
  const required = (text.match(/ADD COLUMN `\w+`[^,;]*/gi) ?? []).filter((column) => /NOT NULL/i.test(column) && !/DEFAULT/i.test(column));
  return [...breaking, ...required];
}

/**
 * While a release rolls out, the previous one still runs, and going back to it must stay possible
 * without restoring a backup. So migrations only add. Remove things in a later release, when nothing
 * uses them any more, and only after moving SINCE with a note in docs/DEPLOYMENT.md.
 */
it("migrations only add things that the previous release can ignore", () => {
  const problems = readdirSync(MIGRATIONS)
    .filter((name) => name >= SINCE && !name.endsWith(".toml"))
    .flatMap((name) => breaksOldRelease(readFileSync(path.join(MIGRATIONS, name, "migration.sql"), "utf8")).map((found) => `${name}: ${found}`));
  expect(problems).toEqual([]);
});

it("notices what would break it", () => {
  expect(breaksOldRelease("ALTER TABLE `Post` DROP COLUMN `title`;")).toEqual(["DROP COLUMN"]);
  expect(breaksOldRelease("ALTER TABLE `Post` RENAME COLUMN `a` TO `b`;")).toEqual(["RENAME"]);
  expect(breaksOldRelease("ALTER TABLE `Post` ADD COLUMN `a` INTEGER NOT NULL, ADD COLUMN `b` INTEGER NOT NULL DEFAULT 0;")).toHaveLength(1);
  expect(breaksOldRelease("-- DROP TABLE `Post`\nCREATE TABLE `New` (`id` INTEGER NOT NULL);")).toEqual([]);
});
