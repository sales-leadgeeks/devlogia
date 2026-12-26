// @vitest-environment node
import { spawnSync } from "node:child_process";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { planFreshDatabase, uniqueDatabaseName } from "../../scripts/database/db-fresh.mjs";
import { exitCodeOf } from "../../scripts/utils/run-e2e-full.mjs";

const repoRoot = path.resolve(__dirname, "../..");
const fixed = { now: new Date("2026-12-26T01:02:03Z"), random: () => 0 };

describe("db:fresh planning", () => {
  it("derives a new database on the same local server and keeps credentials and options", () => {
    const plan = planFreshDatabase("mysql://root:p%40ss@localhost:3306/devlogia?connection_limit=5", fixed);
    expect(plan).toMatchObject({
      provider: "mysql",
      database: "devlogia_fresh_20261226010203_0000",
      url: "mysql://root:p%40ss@localhost:3306/devlogia_fresh_20261226010203_0000?connection_limit=5",
    });
  });

  it("creates a sibling file for SQLite", () => {
    expect(planFreshDatabase("file:./dev.db", fixed)).toMatchObject({
      provider: "sqlite",
      url: "file:./dev_fresh_20261226010203_0000.db",
      filePath: path.join(repoRoot, "prisma/sqlite/dev_fresh_20261226010203_0000.db"),
    });
  });

  it("stays within MySQL's 64-character limit and never repeats a name", () => {
    expect(uniqueDatabaseName("x".repeat(80), fixed)).toHaveLength(64);
    expect(uniqueDatabaseName("a")).not.toBe(uniqueDatabaseName("a", fixed));
  });

  it.each([
    [undefined, /not set/],
    ["mysql://app:secret@db.example.com:3306/devlogia", /Refusing to create a database on "db.example.com"/],
    ["postgres://localhost/devlogia", /must use mysql/],
    ["nonsense", /not a valid URL/],
  ])("refuses %s", (url, message) => {
    expect(() => planFreshDatabase(url, fixed)).toThrow(message);
  });

  it("rejects names that would need quoting", () => {
    expect(() => planFreshDatabase("mysql://root@localhost/dev", { name: "a`; DROP DATABASE dev" })).toThrow(
      /must match/,
    );
  });
});

describe("run-e2e-full", () => {
  it("treats a process that never started or was killed as a failure", () => {
    expect(exitCodeOf({ status: null, signal: null, error: new Error("ENOENT") })).toBe(1);
    expect(exitCodeOf({ status: null, signal: "SIGKILL" })).toBe(1);
    expect(exitCodeOf({ status: 3, signal: null })).toBe(3);
    expect(exitCodeOf({ status: 0, signal: null })).toBe(0);
  });

  it("exits non-zero when no database is reachable", () => {
    const result = spawnSync(process.execPath, ["scripts/utils/run-e2e-full.mjs"], {
      cwd: repoRoot,
      encoding: "utf8",
      env: {
        // No pnpm or docker on PATH, so nothing can be started, and port 1 is closed.
        NODE_ENV: "test",
        PATH: "/nonexistent",
        DATABASE_URL: "mysql://root:root@127.0.0.1:1/devlogia_test",
      },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("no E2E spec ran");
  });
});
