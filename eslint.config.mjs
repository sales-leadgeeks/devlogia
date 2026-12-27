import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Server code logs with `logger`, which knows the request and removes personal data.
    files: ["src/app/api/**", "src/lib/**", "src/*.ts"],
    ignores: ["src/lib/client/**", "src/lib/hooks/**", "**/__tests__/**"],
    rules: { "no-console": "error" },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Generated and local runtime artifacts:
    "node_modules/**",
    ".verify-migrations/**",
    "packages/*/node_modules/**",
    "packages/*/dist/**",
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
    "public/uploads/**",
    ".qwen/**",
    ".omo/**",
  ]),
]);

export default eslintConfig;
