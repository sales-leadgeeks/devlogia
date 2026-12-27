import { defineConfig, devices } from "@playwright/test";
import { existsSync } from "node:fs";

const nodeProcess = process as typeof process & {
  loadEnvFile?: (path?: string) => void;
};

// Specs need the same secrets and database as the server under test. In CI that is the `.env`
// `pnpm start` reads; locally `.env.test`. Variables that are already set always win.
const envFile = process.env.CI ? ".env" : ".env.test";
if (existsSync(envFile)) {
  nodeProcess.loadEnvFile?.(envFile);
}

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
      command: "node tests/e2e/support/ai-server.mjs",
      url: "http://127.0.0.1:3002/health",
      reuseExistingServer: !process.env.CI,
    },
    {
      command: process.env.CI
        ? "pnpm start"
        : "pnpm exec next dev --hostname 0.0.0.0 --port 3001",
      port: 3001,
      reuseExistingServer: !process.env.CI,
      timeout: 120 * 1000,
      env: {
        ...process.env,
        NEXTAUTH_URL: "http://127.0.0.1:3001",
        // The AI tools talk to the stand-in above, never to a real provider.
        AI_PROVIDER: "openai",
        AI_API_KEY: "e2e",
        AI_OPENAI_BASE_URL: "http://127.0.0.1:3002/v1",
        AI_FALLBACK_PROVIDERS: "",
      },
    },
  ],
  projects: [
    {
      // Default unauthenticated project (public pages, login page)
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
