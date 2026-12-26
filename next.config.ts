import { execSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";

import type { NextConfig } from "next";
import createMDX from "@next/mdx";

import { PRIVATE_CACHE_CONTROL, privateApiSource } from "./src/lib/api/cache-policy";
import { SANDBOX_PATH, STATIC_SECURITY_HEADERS } from "./src/lib/security/headers";

if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = "fake://stub";
}

const withMDX = createMDX({ extension: /\.mdx?$/ });

function resolveGitSha() {
  try {
    return (
      process.env.NEXT_PUBLIC_GIT_SHA ??
      process.env.VERCEL_GIT_COMMIT_SHA ??
      execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] })
        .toString()
        .trim()
    );
  } catch {
    return "unknown";
  }
}

function resolveSchemaVersion() {
  if (process.env.NEXT_PUBLIC_SCHEMA_VERSION) {
    return process.env.NEXT_PUBLIC_SCHEMA_VERSION;
  }

  try {
    const migrationsDir = path.join(process.cwd(), "prisma", "migrations");
    const entries = readdirSync(migrationsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    return entries.at(-1) ?? "unknown";
  } catch {
    return "unknown";
  }
}

const buildTime = new Date().toISOString();
const gitSha = resolveGitSha();
const schemaVersion = resolveSchemaVersion();

const nextConfig: NextConfig = {
  poweredByHeader: false,
  pageExtensions: ["ts", "tsx", "mdx"],
  allowedDevOrigins: ["127.0.0.1"],
  experimental: {
    optimizePackageImports: ["sonner", "zod"],
  },
  images: {
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 60 * 60,
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: Object.entries(STATIC_SECURITY_HEADERS).map(([key, value]) => ({ key, value })),
      },
      {
        // Articles open it in a frame.
        source: SANDBOX_PATH,
        headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }],
      },
      {
        source: "/((?!uploads/).*)\\.(js|css|woff2|ttf|svg|png|jpg|jpeg|gif|webp)",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        // Must stay last: the last matching rule wins.
        source: privateApiSource(),
        headers: [{ key: "Cache-Control", value: PRIVATE_CACHE_CONTROL }],
      },
    ];
  },
  env: {
    NEXT_PUBLIC_BUILD_TIME: buildTime,
    NEXT_PUBLIC_GIT_SHA: gitSha,
    NEXT_PUBLIC_SCHEMA_VERSION: schemaVersion,
  },
};

export default withMDX(nextConfig);
