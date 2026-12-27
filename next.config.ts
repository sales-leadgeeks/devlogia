import { execSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { NextConfig } from "next";
import createMDX from "@next/mdx";

import packageInfo from "./package.json";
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

/**
 * Hosts the image optimizer may fetch from: where uploads are stored, and `IMAGE_HOSTS`. The names
 * also go to the browser code, which shows images from anywhere else as they are.
 */
function resolveImageHosts() {
  const storage = [process.env.SUPABASE_URL, process.env.S3_PUBLIC_URL, process.env.S3_ENDPOINT].flatMap((url) =>
    url && URL.canParse(url) && !url.includes("<") ? [new URL(url).host] : [],
  );
  const extra = (process.env.IMAGE_HOSTS ?? "").split(",").map((host) => host.trim()).filter(Boolean);
  return [...new Set([...storage, ...extra])];
}

const imageHosts = resolveImageHosts();
const buildTime = new Date().toISOString();
const gitSha = resolveGitSha();
const schemaVersion = resolveSchemaVersion();

const nextConfig: NextConfig = {
  // Next.js would write a hint for agents into AGENTS.md with every build. The file has its own.
  agentRules: false,
  // For the Dockerfile: a folder with the server and only the packages it uses.
  output: process.env.BUILD_STANDALONE === "1" ? "standalone" : undefined,
  poweredByHeader: false,
  pageExtensions: ["ts", "tsx", "mdx"],
  allowedDevOrigins: ["127.0.0.1"],
  experimental: {
    agentUpgrade: false,
    optimizePackageImports: ["sonner", "zod"],
  },
  // Vercel has a cache of its own.
  cacheHandler: process.env.VERCEL ? undefined : fileURLToPath(new URL("./cache-handler.mjs", import.meta.url)),
  images: {
    // Smaller pictures are made once and kept on the disk. The oldest go first.
    maximumDiskCacheSize: 1024 ** 3,
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 31 * 24 * 60 * 60, // Uploads get a new name for every file.
    qualities: [75],
    localPatterns: [{ pathname: "/**", search: "" }],
    remotePatterns: imageHosts.map((host) => {
      const { hostname, port } = new URL(`https://${host}`);
      return { protocol: "https" as const, hostname, port };
    }),
  },
  async redirects() {
    return [
      { source: "/internal/reviews", destination: "/admin/submissions", permanent: true },
      { source: "/admin/insights/:path*", destination: "/admin/analytics", permanent: true },
      { source: "/api/docs", destination: "/api-docs", permanent: true },
      { source: "/api/docs/openapi.json", destination: "/api/openapi.json", permanent: true },
      // Before there was a search page, the list of posts did everything. The query string is kept.
      { source: "/blog", has: [{ type: "query", key: "q", value: ".+" }], destination: "/search", permanent: true },
      {
        source: "/blog",
        has: [{ type: "query", key: "tag", value: "(?<tag>[a-z0-9-]+)" }],
        missing: [{ type: "query", key: "q", value: ".+" }],
        destination: "/blog/tags/:tag",
        permanent: true,
      },
    ];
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
        // Files in `public/` keep their name when they change, so they are never cached for good.
        // Next.js itself does that for everything under `/_next/static`, whose names are hashes.
        source: "/((?!uploads/|_next/).*)\\.(svg|png|jpg|jpeg|gif|webp|ico)",
        headers: [{ key: "Cache-Control", value: "public, max-age=3600, stale-while-revalidate=86400" }],
      },
      {
        // The browser has to notice a new version at once.
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache" }],
      },
      {
        // Must stay last: the last matching rule wins.
        source: privateApiSource(),
        headers: [{ key: "Cache-Control", value: PRIVATE_CACHE_CONTROL }],
      },
    ];
  },
  env: {
    NEXT_PUBLIC_IMAGE_HOSTS: imageHosts.join(","),
    NEXT_PUBLIC_BUILD_TIME: buildTime,
    NEXT_PUBLIC_APP_VERSION: packageInfo.version,
    NEXT_PUBLIC_GIT_SHA: gitSha,
    NEXT_PUBLIC_SCHEMA_VERSION: schemaVersion,
  },
};

export default withMDX(nextConfig);
