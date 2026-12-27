import { defineConfig, devices } from "@playwright/test";
import { existsSync } from "node:fs";
import path from "node:path";

const nodeProcess = process as typeof process & {
  loadEnvFile?: (path?: string) => void;
};

// Specs need the same secrets and database as the server under test. In CI that is the `.env`
// `pnpm start` reads; locally `.env.test`. Variables that are already set always win.
const envFile = process.env.CI ? ".env" : ".env.test";
if (existsSync(envFile)) {
  nodeProcess.loadEnvFile?.(envFile);
}

const STAND_INS = "http://127.0.0.1:3002";
const STRIPE_WEBHOOK_SECRET = "whsec_e2e";

/** The site under test. Everything outside of it is played by tests/e2e/support/stand-ins.mjs. */
const siteServer = (port: number, command: string, env: Record<string, string> = {}) => ({
  command,
  port,
  reuseExistingServer: !process.env.CI,
  timeout: 120 * 1000,
  env: {
    ...(process.env as Record<string, string>),
    NEXTAUTH_URL: `http://127.0.0.1:${port}`,
    AI_PROVIDER: "openai",
    AI_API_KEY: "e2e",
    AI_OPENAI_BASE_URL: `${STAND_INS}/v1`,
    AI_FALLBACK_PROVIDERS: "",
    BILLING_PROVIDER: "stripe",
    STRIPE_SECRET_KEY: "sk_test_e2e",
    STRIPE_WEBHOOK_SECRET,
    STRIPE_API_BASE_URL: STAND_INS,
    FEDERATION_INDEX_URL: `${STAND_INS}/federation`,
    FEDERATION_API_KEY: "e2e",
    SENTRY_DSN: "http://key@127.0.0.1:3002/1",
    METRICS_API_KEY: "e2e-metrics",
    // Both sites share the database, so either of them may send an email. The specs look in one folder.
    EMAIL_LOG_DIR: path.resolve(process.env.EMAIL_LOG_DIR ?? ".mail"),
    ...env,
  },
});

export default defineConfig({
  testDir: "tests/e2e",
  // Limit parallelism so that concurrent logins don't race against each other
  // on the shared remote DB. 2 workers is a good balance between speed and stability.
  workers: process.env.CI ? 2 : 2,
  fullyParallel: true,
  retries: process.env.CI ? 2 : 0,
  timeout: 120 * 1000,
  expect: {
    timeout: 30 * 1000,
  },
  reporter: [["list"], ["html", { open: "never" }]],
  globalSetup: "tests/e2e/global-setup.ts",
  use: {
    actionTimeout: 30 * 1000,
    baseURL: "http://127.0.0.1:3001",
    navigationTimeout: 60 * 1000,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "node tests/e2e/support/stand-ins.mjs",
      url: `${STAND_INS}/health`,
      reuseExistingServer: !process.env.CI,
      env: { STRIPE_WEBHOOK_SECRET },
    },
    siteServer(3001, process.env.CI ? "pnpm start" : "pnpm exec next dev --hostname 0.0.0.0 --port 3001"),
    // The second site needs the production build.
    ...(process.env.CI ? [siteServer(3003, "node tests/e2e/support/second-site.mjs", { BETA_MODULES: "none", PORT: "3003" })] : []),
  ],
  projects: [
    {
      name: "chromium",
      testIgnore: "modules-off.spec.ts",
      use: { ...devices["Desktop Chrome"] },
    },
    ...(process.env.CI
      ? [{ name: "modules-off", testMatch: "modules-off.spec.ts", use: { ...devices["Desktop Chrome"], baseURL: "http://127.0.0.1:3003" } }]
      : []),
  ],
});
