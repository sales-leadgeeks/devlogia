/**
 * Starts the production build a second time, with other settings from the environment. It gets its
 * own copy, because a running site writes the pages it renders into the folder of its build.
 */
import { spawn } from "node:child_process";
import { cpSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = process.cwd();
const copy = path.join(tmpdir(), "devlogia-second-site");
/** Leftovers of the build, and the pages that the first site has rendered by now. */
const SKIPPED = /^\.next\/(cache|dev|trace|types|server\/route-cache)$/;

rmSync(copy, { recursive: true, force: true });
cpSync(path.join(root, ".next"), path.join(copy, ".next"), { recursive: true, verbatimSymlinks: true, filter: (source) => !SKIPPED.test(path.relative(root, source)) });
for (const name of ["node_modules", "package.json", "next.config.ts", "tsconfig.json", "src", "public", "prisma", ".env"]) {
  symlinkSync(path.join(root, name), path.join(copy, name));
}

const site = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "start", "--port", process.env.PORT ?? "3003"], { cwd: copy, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => site.kill(signal));
}
site.on("exit", (code) => process.exit(code ?? 0));
