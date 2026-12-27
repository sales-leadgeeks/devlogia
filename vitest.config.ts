import { configDefaults, defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  plugins: [
    {
      // Next.js turns an imported picture into an object with its size.
      name: "next-images",
      enforce: "pre",
      load: (id) => (/\.(png|jpe?g|webp|avif)$/.test(id) ? `export default ${JSON.stringify({ src: `/${path.basename(id)}`, width: 1, height: 1 })}` : null),
    },
  ],
  test: {
    globals: true,
    setupFiles: ["./vitest.setup.ts"],
    coverage: {
      reporter: ["text-summary", "lcov"],
      reportsDirectory: "./coverage",
      include: ["src/**/*.{ts,tsx}", "packages/sdk/src/**/*.ts"],
      thresholds: {
        "src/lib/**": { lines: 85 },
        "src/app/api/**": { lines: 85 },
      },
    },
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "jsdom",
          include: [
            "src/**/*.test.{ts,tsx}",
            "src/**/*.spec.{ts,tsx}",
            "tests/**/*.test.{ts,tsx}",
            "tests/**/*.spec.{ts,tsx}",
            "packages/sdk/src/**/*.test.ts",
            "packages/sdk/src/**/*.spec.ts",
          ],
          exclude: [...configDefaults.exclude, "tests/e2e/**", "tests/integration/**"],
        },
      },
      {
        // Runs the real route handlers against a real database created for this run.
        extends: true,
        test: {
          name: "integration",
          environment: "node",
          include: ["tests/integration/**/*.test.ts"],
          globalSetup: ["./tests/integration/global-setup.ts"],
          setupFiles: ["./tests/integration/setup.ts"],
          testTimeout: 15_000,
        },
      },
    ],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "next/root-params": path.resolve(__dirname, "./tests/mocks/root-params.ts"),
      pino: path.resolve(__dirname, "./tests/mocks/pino.ts"),
      ioredis: path.resolve(__dirname, "./tests/mocks/ioredis.ts"),
      "@supabase/supabase-js": path.resolve(__dirname, "./tests/mocks/supabase.ts"),
      "@asteasolutions/zod-to-openapi": path.resolve(__dirname, "./tests/mocks/zod-to-openapi.ts"),
    },
  },
});
