#!/usr/bin/env node
/**
 * Starts the whole site from docker-compose.yml with empty volumes, uses it like its first owner,
 * and removes everything again:
 *
 *   node scripts/docker/smoke-test.mjs [--build] [--keep]
 *
 * It has a project name and ports of its own, so it does not touch a site that runs already.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { deflateSync } from "node:zlib";

const flags = new Set(process.argv.slice(2));
const folder = mkdtempSync(path.join(tmpdir(), "devlogia-smoke-"));
const envFile = path.join(folder, "site.env");
const port = "3101";
const site = `http://127.0.0.1:${port}`;
const owner = { email: "owner@smoke.example", password: randomBytes(12).toString("hex") };
const secret = () => randomBytes(32).toString("base64");

writeFileSync(
  envFile,
  Object.entries({
    NEXTAUTH_SECRET: secret(),
    NEXTAUTH_URL: site,
    NEXT_PUBLIC_APP_URL: site,
    DATA_ENCRYPTION_KEY: secret(),
    CRON_SECRET: secret(),
    METRICS_API_KEY: "smoke",
    STORAGE_DRIVER: "local",
    EMAIL_PROVIDER: "none",
  })
    .map(([name, value]) => `${name}=${value}`)
    .join("\n"),
);

function compose(args, { quiet = false, mayFail = false } = {}) {
  const env = { ...process.env, ENV_FILE: envFile, APP_PORT: port, MYSQL_PORT: "3316", MYSQL_PASSWORD: "smoke", MYSQL_ROOT_PASSWORD: "smoke" };
  const result = spawnSync("docker", ["compose", "--project-name", "devlogia-smoke", "--env-file", "/dev/null", "--profile", "app", ...args], {
    env,
    encoding: "utf8",
    stdio: ["ignore", quiet ? "pipe" : "inherit", "inherit"],
  });
  if (result.status !== 0 && !mayFail) {
    throw new Error(`docker compose ${args[0]} failed`);
  }
  return result.stdout?.trim() ?? "";
}

/** A browser with cookies, as far as this test needs one. */
const cookies = new Map();
async function request(address, options = {}) {
  const response = await fetch(new URL(address, site), {
    redirect: "manual",
    ...options,
    headers: { Origin: site, Cookie: [...cookies].map((pair) => pair.join("=")).join("; "), ...options.headers },
  });
  for (const cookie of response.headers.getSetCookie()) {
    const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie);
    cookies.set(name, value);
  }
  return response;
}

function check(what, isTrue, details = "") {
  if (!isTrue) {
    throw new Error(`${what}: no ${details}`);
  }
  console.log(`ok  ${what}`);
}

async function read(address, options) {
  const response = await request(address, options);
  const text = await response.text();
  return { status: response.status, type: response.headers.get("content-type") ?? "", text };
}

async function waitUntilHealthy() {
  for (const deadline = Date.now() + 120_000; Date.now() < deadline; await wait(1_000)) {
    const id = compose(["ps", "--quiet", "app"], { quiet: true });
    const state = id && spawnSync("docker", ["inspect", "--format", "{{.State.Health.Status}}", id], { encoding: "utf8" }).stdout.trim();
    if (state === "healthy") {
      return;
    }
  }
  throw new Error("The site did not become healthy within two minutes");
}

/** A small red PNG, so that the test needs no file. */
function png() {
  const crcTable = Array.from({ length: 256 }, (_, n) => Array.from({ length: 8 }).reduce((c) => (c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1), n) >>> 0);
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = (body.reduce((c, byte) => crcTable[(c ^ byte) & 255] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc);
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.from([0, 0, 0, 64, 0, 0, 0, 64, 8, 2, 0, 0, 0]);
  const rows = Buffer.concat(Array.from({ length: 64 }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(64 * 3, Buffer.from([200, 30, 30]))])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

async function run() {
  compose(["up", "--detach", ...(flags.has("--build") ? ["--build"] : [])]);
  await waitUntilHealthy();
  check("runs without root", compose(["exec", "app", "id", "-u"], { quiet: true }) === "1000");
  check("shows an empty blog", (await read("/blog")).status === 200);

  compose(["run", "--rm", "--no-deps", "--env", `SEED_SUPERADMIN_EMAIL=${owner.email}`, "--env", `SEED_SUPERADMIN_PASSWORD=${owner.password}`, "migrate", "node_modules/.bin/tsx", "prisma/seed-production.ts"]);
  const { csrfToken } = await (await request("/api/auth/csrf")).json();
  await request("/api/auth/callback/credentials", { method: "POST", body: new URLSearchParams({ csrfToken, email: owner.email, password: owner.password, json: "true" }) });
  const session = await (await request("/api/auth/session")).json();
  check("signs in the first account", session.user?.email === owner.email, JSON.stringify(session));
  check("shows the console", (await read("/admin/dashboard")).status === 200);

  const form = new FormData();
  form.set("file", new Blob([png()], { type: "image/png" }), "red.png");
  const upload = await read("/api/uploadthing", { method: "POST", body: form });
  check("stores an image", upload.status < 300, upload.text);
  const image = /\/uploads\/[^"\\]+/.exec(upload.text)[0];
  check("serves the image", (await read(image)).type === "image/png");
  const small = await read(`/_next/image?url=${encodeURIComponent(image)}&w=64&q=75`, { headers: { Accept: "image/webp" } });
  check("makes a smaller version", small.type === "image/webp", `${small.status} ${small.type}`);

  const title = `Hello from a container ${Date.now()}`;
  const post = await read("/api/admin/posts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, slug: "hello", summary: "A test", contentMdx: `# Text\n\n![Red](${image})\n\n\`\`\`js\nconst a = 1;\n\`\`\``, status: "PUBLISHED", override: true }),
  });
  check("publishes an article", post.status === 201, post.text);
  check("serves the article", (await read("/blog/hello")).text.includes(title));
  // The list was cached while it was empty.
  check("lists the article", (await read("/blog")).text.includes(title));
  check("knows its address", (await read("/sitemap.xml")).text.includes(`${site}/blog/hello`) && (await read("/robots.txt")).text.includes(site));

  compose(["restart", "app"]);
  await waitUntilHealthy();
  check("still has the article after a restart", (await read("/blog/hello")).text.includes(title));
  check("still has the image", (await read(image)).status === 200);
  compose(["restart", "scheduler"]);
  let health;
  for (let attempt = 0; attempt < 30 && health?.status !== "ok"; attempt += 1) {
    await wait(1_000);
    health = JSON.parse((await read("/api/health", { headers: { Authorization: "Bearer smoke" } })).text);
  }
  check("is healthy, with every job done", health.status === "ok", JSON.stringify(health));
}

try {
  run.startedAt = Date.now();
  await run();
  console.log(`The image works (${Math.round((Date.now() - run.startedAt) / 1_000)} s).`);
} catch (error) {
  console.error(`FAILED  ${error.message}`);
  compose(["logs", "--tail", "40"], { mayFail: true });
  process.exitCode = 1;
} finally {
  if (!flags.has("--keep")) {
    compose(["down", "--volumes", "--timeout", "2"], { mayFail: true });
  }
  rmSync(folder, { recursive: true, force: true });
}
