import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { checkEnvironment, trimEnvironment, ENV_SCHEMA, validateEnvironment } from "@/lib/env";

import { checkTemplates, namesInCode, namesInTemplate } from "../../../scripts/utils/check-env.mjs";

const SECRET = "a-long-random-secret-with-many-characters";
const good = {
  NODE_ENV: "production",
  DATABASE_URL: "mysql://user:pass@db:3306/devlogia",
  NEXTAUTH_URL: "https://blog.example.com",
  NEXTAUTH_SECRET: SECRET,
  CRON_SECRET: SECRET,
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
  REDIS_URL: "redis://redis:6379",
  EMAIL_PROVIDER: "resend",
  RESEND_API_KEY: "key",
  EMAIL_FROM: "a@example.com",
};
const names = (problems: readonly { name: string }[]) => problems.map(({ name }) => name).sort();
const errors = (changes: Record<string, string | undefined>) => names(checkEnvironment({ ...good, ...changes }).errors);
const warnings = (changes: Record<string, string | undefined>) => names(checkEnvironment({ ...good, ...changes }).warnings);

describe("environment", () => {
  it("has nothing to say about a complete one", () => {
    expect(checkEnvironment(good)).toEqual({ errors: [], warnings: [] });
  });

  it("requires what the server cannot run without", () => {
    expect(names(checkEnvironment({}).errors)).toEqual(["DATABASE_URL", "NEXTAUTH_SECRET", "NEXTAUTH_URL"]);
    expect(errors({ DATABASE_URL: "postgres://x" })).toEqual(["DATABASE_URL"]);
    // A password from `openssl rand -base64` often has a slash.
    expect(errors({ DATABASE_URL: "mysql://devlogia:kR3/x9Zq+Lm8vT1=@mysql:3306/devlogia" })).toEqual(["DATABASE_URL"]);
    expect(errors({ DATABASE_URL: "mysql://devlogia:kR3%2Fx9Zq@mysql:3306/devlogia" })).toEqual([]);
    expect(errors({ DATABASE_URL: "fake://stub" })).toEqual(["DATABASE_URL"]);
    expect(errors({ NEXTAUTH_SECRET: undefined, AUTH_SECRET: SECRET })).toEqual([]);
  });

  it("refuses weak and well-known secrets on a public site, and only warns on a local one", () => {
    expect(errors({ NEXTAUTH_SECRET: "changeme" })).toEqual(["NEXTAUTH_SECRET", "NEXTAUTH_SECRET"]);
    expect(errors({ CRON_SECRET: "devlogia-cron-secret" })).toEqual(["CRON_SECRET"]);
    const local = { NEXTAUTH_URL: "http://localhost:3001", NEXTAUTH_SECRET: "test-secret" };
    expect(errors(local)).toEqual([]);
    expect(warnings(local)).toContain("NEXTAUTH_SECRET");
  });

  it("knows the values in the templates", () => {
    const template = readFileSync(".env.example", "utf8") + readFileSync(".env.production.example", "utf8");
    for (const name of ["NEXTAUTH_SECRET", "CRON_SECRET", "WEBHOOKS_SIGNING_SECRET", "WEBHOOK_SIGNING_KEY"]) {
      for (const [, value] of template.matchAll(new RegExp(`^${name}="([^"]+)"`, "gm"))) {
        expect(errors({ [name]: value }), `${name}=${value}`).toContain(name);
      }
    }
  });

  it("checks formats and what belongs together", () => {
    expect(errors({ POSTS_RATE_LIMIT: "many" })).toEqual(["POSTS_RATE_LIMIT"]);
    expect(errors({ PLATFORM_FEE_PCT: "15" })).toEqual(["PLATFORM_FEE_PCT"]);
    expect(errors({ WEBHOOKS_OUTBOUND_URLS: "https://example.com" })).toEqual(["WEBHOOKS_OUTBOUND_URLS"]);
    expect(errors({ DATA_ENCRYPTION_KEY: "short" })).toEqual(["DATA_ENCRYPTION_KEY"]);
    expect(errors({ STORAGE_DRIVER: "s3" })).toEqual(["S3_ACCESS_KEY_ID", "S3_BUCKET", "S3_SECRET_ACCESS_KEY"]);
    expect(errors({ REDIS_URL: "", REDIS_REQUIRED: "true" })).toEqual(["REDIS_URL"]);
    expect(errors({ NEXTAUTH_URL: "http://blog.example.com" })).toEqual(["NEXTAUTH_URL"]);
    expect(errors({ NEXT_PUBLIC_APP_URL: "http://localhost:3001" })).toEqual(["NEXT_PUBLIC_APP_URL"]);
    // An empty value in a template means "not set".
    expect(errors(Object.fromEntries(Object.keys(ENV_SCHEMA).filter((name) => !(name in good)).map((name) => [name, ""])))).toEqual([]);
  });

  it("warns about features that silently do nothing", () => {
    expect(warnings({ CRON_SECRET: "", DATA_ENCRYPTION_KEY: "", REDIS_URL: "", EMAIL_PROVIDER: "", EMAIL_FROM: "" })).toEqual([
      "CRON_SECRET",
      "DATA_ENCRYPTION_KEY",
      "EMAIL_PROVIDER",
      "REDIS_URL",
    ]);
    expect(warnings({ WEBHOOKS_OUTBOUND_URLS: '["https://example.com/hook"]' })).toEqual(["WEBHOOKS_SIGNING_SECRET"]);
  });

  it("stops a production server, but not a development one, and never prints a value", () => {
    const output = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    const exit = vi.fn();
    validateEnvironment({ ...good, NEXTAUTH_SECRET: "hunter2" }, exit);
    expect(exit).toHaveBeenCalledWith(1);
    expect(output.mock.calls.flat().join("\n")).toContain("- NEXTAUTH_SECRET must have at least 32 characters");
    expect(output.mock.calls.flat().join("\n")).not.toContain("hunter2");
    exit.mockClear();
    validateEnvironment({ ...good, NODE_ENV: "development", DATABASE_URL: "" }, exit);
    validateEnvironment(good, exit);
    expect(exit).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

describe("environment templates", () => {
  it("match the code", () => expect(checkTemplates()).toEqual([]));

  it("finds names in all the ways they are read", () => {
    const code = 'process.env.ONE; env.TWO; process.env["THREE"]; const { FOUR, FIVE: five } = process.env; Env.NOT_THIS';
    expect([...namesInCode(code)].sort()).toEqual(["FIVE", "FOUR", "ONE", "THREE", "TWO"]);
    expect([...namesInTemplate('ONE="1"\n# TWO=""\n# Text about THREE\n')]).toEqual(["ONE", "TWO"]);
  });
});

it("spaces around a value do no harm", () => {
  const env = { CRON_SECRET: "abc \n", MAINTENANCE_MODE: "true ", NAME: "two words", EMPTY: "" };
  trimEnvironment(env);
  expect(env).toEqual({ CRON_SECRET: "abc", MAINTENANCE_MODE: "true", NAME: "two words", EMPTY: "" });
});
