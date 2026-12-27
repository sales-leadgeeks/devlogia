#!/usr/bin/env node
/**
 * Compares the environment variables the code reads with the ones `.env.example` explains, in both
 * directions, and checks that the other templates contain nothing `.env.example` does not know.
 *
 *   pnpm env:check
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const REFERENCE = ".env.example";
const TEMPLATES = [".env.test", ".env.ci", ".env.production.example"];
const SOURCES = ["src", "scripts", "prisma", "packages", "tests/e2e"];
const CODE = /\.(ts|tsx|mjs|cjs|js)$/;
const SKIPPED = /(^|\/)(node_modules|dist|__tests__|\.next)(\/|$)|\.test\.tsx?$|check-env\.mjs$/;

/** Set by Node, the shell, tools or the hosting platform, never by a template. */
export const PLATFORM = new Set([
  "CI", "HOME", "MYSQL_PWD", "NEXT_PHASE", "NEXT_RUNTIME", "NODE_ENV", "PATH", "PLAYWRIGHT_INSTALL_BROWSERS", "PLAYWRIGHT_INSTALL_DEPS", "PORT", "TZ", "VERCEL", "VERCEL_ENV", "VERCEL_GIT_COMMIT_SHA", "VERCEL_URL",
]);

/** Names after `env.`, in `env["..."]`, and in `const { A, B } = process.env`. */
export function namesInCode(code) {
  const names = [...code.matchAll(/\benv\??\.([A-Z][A-Z0-9_]+)\b|\benv\[["']([A-Z][A-Z0-9_]+)["']\]/g)].map(
    ([, dotted, quoted]) => dotted ?? quoted,
  );
  for (const [, list] of code.matchAll(/\{([^{}]*)\}\s*=\s*process\.env\b/g)) {
    names.push(...list.split(",").map((entry) => entry.split(":")[0].trim()).filter((name) => /^[A-Z][A-Z0-9_]+$/.test(name)));
  }
  return new Set(names);
}

/** Quoted names, for helpers such as `numberFromEnv("NAME")`. Only good enough to say "not unused". */
const namesInStrings = (code) => [...code.matchAll(/["']([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)["']/g)].map(([, name]) => name);

/** Names in a template. A commented line such as `# NAME="value"` documents an optional variable. */
export function namesInTemplate(template) {
  return new Set([...template.matchAll(/^#?\s?([A-Z][A-Z0-9_]+)=/gm)].map(([, name]) => name));
}

function codeFiles() {
  const nested = SOURCES.flatMap((folder) =>
    readdirSync(path.join(ROOT, folder), { recursive: true, encoding: "utf8" }).map((file) => path.join(folder, file)),
  );
  const topLevel = readdirSync(ROOT).filter((file) => CODE.test(file));
  return [...nested, ...topLevel].filter((file) => CODE.test(file) && !SKIPPED.test(file));
}

export function checkTemplates(read = (file) => readFileSync(path.join(ROOT, file), "utf8")) {
  const used = new Map();
  const mentioned = new Set();
  for (const file of codeFiles()) {
    const code = read(file);
    for (const name of namesInCode(code)) {
      used.set(name, [...(used.get(name) ?? []), file]);
    }
    // The schema names variables to check them, not to use them.
    for (const name of file === path.join("src", "lib", "env.ts") ? [] : namesInStrings(code)) {
      mentioned.add(name);
    }
  }
  const compose = "docker-compose.yml";
  // Compose fills in `${NAME}`, from .env as well.
  for (const [, name] of read(compose).matchAll(/(?<!\$)\$\{([A-Z][A-Z0-9_]+)/g)) {
    used.set(name, [...(used.get(name) ?? []), compose]);
  }
  const documented = namesInTemplate(read(REFERENCE));
  const problems = [];
  for (const [name, files] of [...used].sort()) {
    if (!documented.has(name) && !PLATFORM.has(name)) {
      problems.push(`${name} is read in ${files[0]} but missing in ${REFERENCE}`);
    }
  }
  for (const name of [...documented].sort()) {
    if (!used.has(name) && !mentioned.has(name)) {
      problems.push(`${name} is in ${REFERENCE} but nothing reads it`);
    }
  }
  for (const template of TEMPLATES) {
    for (const name of namesInTemplate(read(template))) {
      if (!documented.has(name)) {
        problems.push(`${name} is in ${template} but not in ${REFERENCE}`);
      }
    }
  }
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problems = checkTemplates();
  if (problems.length > 0) {
    console.error(["The environment templates do not match the code:", ...problems.map((problem) => `  - ${problem}`)].join("\n"));
    process.exit(1);
  }
  console.log("The environment templates match the code.");
}
