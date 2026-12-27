import { z } from "zod";

/**
 * Checks the environment once, when the server starts. A wrong value then stops a production server
 * with a list of what to fix, instead of failing in the middle of somebody's request a week later.
 *
 * Everything is optional unless a rule below says otherwise, because most features are off until
 * they are configured. `.env.example` explains every variable; `pnpm env:check` keeps it complete.
 */

type Environment = Readonly<Record<string, string | undefined>>;
export type EnvProblem = { readonly name: string; readonly message: string };
export type EnvReport = { readonly errors: readonly EnvProblem[]; readonly warnings: readonly EnvProblem[] };

const number = ({ min = 1, max, integer = true }: { min?: number; max?: number; integer?: boolean } = {}) => {
  const base = z.coerce.number("must be a number").min(min, `must be at least ${min}`);
  const limited = max === undefined ? base : base.max(max, `must be at most ${max}`);
  return integer ? limited.int("must be a whole number") : limited;
};
const flag = z.enum(["true", "false"], "must be true or false");
const oneOf = (...values: [string, ...string[]]) =>
  z.string().refine((value) => values.includes(value.trim().toLowerCase()), `must be one of: ${values.join(", ")}`);
const url = (...protocols: string[]) =>
  z.string().refine(
    (value) => URL.canParse(value) && protocols.includes(new URL(value).protocol.slice(0, -1)),
    `must be a URL that starts with ${protocols.map((protocol) => `${protocol}://`).join(" or ")}`,
  );
const web = url("https", "http");
const encryptionKeys = z.string().refine(
  (value) => value.split(",").every((key) => Buffer.from(key.trim(), "base64").length === 32),
  "must be a base64 key of 32 bytes, or several separated by commas. Create one with: openssl rand -base64 32",
);
const urlList = z.string().refine((value) => {
  try {
    const list: unknown = JSON.parse(value);
    return Array.isArray(list) && list.every((entry) => typeof entry === "string" && /^https?:\/\//.test(entry) && URL.canParse(entry));
  } catch {
    return false;
  }
}, 'must be a JSON array of URLs, for example ["https://example.com/hook"]');

/** Variables whose value has a form. The others are free text, such as keys and names. */
export const ENV_SCHEMA = {
  NEXTAUTH_URL: web,
  NEXT_PUBLIC_APP_URL: web,
  NEXTAUTH_DEBUG: flag,
  MAINTENANCE_MODE: flag,
  TRUSTED_PROXY_HOPS: number({ min: 0, max: 10 }),
  LOGIN_RATE_LIMIT: number(),
  DATA_ENCRYPTION_KEY: encryptionKeys,
  AUDIT_ENCRYPTION_KEY: encryptionKeys,
  REDIS_URL: url("redis", "rediss"),
  RATE_LIMIT_REDIS_URL: url("redis", "rediss"),
  REDIS_REQUIRED: flag,
  REDIS_RETRY_COOLDOWN_MS: number(),
  POSTS_RATE_LIMIT: number(),
  POSTS_RATE_LIMIT_WINDOW_MS: number(),
  PAGES_RATE_LIMIT: number(),
  PAGES_RATE_LIMIT_WINDOW_MS: number(),
  RSS_RATE_LIMIT: number(),
  RSS_RATE_LIMIT_WINDOW_MS: number(),
  SITEMAP_RATE_LIMIT: number(),
  SITEMAP_RATE_LIMIT_WINDOW_MS: number(),
  SUBSCRIBE_RATE_LIMIT: number(),
  SUBSCRIBE_RATE_LIMIT_WINDOW_MS: number(),
  EMAIL_PROVIDER: oneOf("resend", "log", "none"),
  NEWSLETTER_DELAY_MINUTES: number({ min: 0, max: 1440 }),
  NEWSLETTER_PROVIDER: oneOf("buttondown", "resend", "none"),
  STORAGE_DRIVER: oneOf("supabase", "s3", "local"),
  SUPABASE_URL: web,
  SUPABASE_MAX_FILE_SIZE_MB: number({ max: 1024 }),
  S3_ENDPOINT: web,
  S3_PUBLIC_URL: web,
  WEBHOOKS_OUTBOUND_URLS: urlList,
  CSP_REPORT_URI: web,
  SENTRY_DSN: web,
  NEXT_PUBLIC_SENTRY_DSN: web,
  LOG_LEVEL: oneOf("fatal", "error", "warn", "info", "debug", "trace", "silent"),
  AI_PROVIDER: oneOf("none", "openai", "groq", "hf", "huggingface"),
  AI_MAX_TOKENS: number(),
  AI_TEMPERATURE: number({ min: 0, max: 2, integer: false }),
  ANALYTICS_PROVIDER: oneOf("plausible", "umami", "none"),
  ANALYTICS_SCRIPT_URL: web,
  BILLING_PROVIDER: oneOf("stripe", "none"),
  PLATFORM_FEE_PCT: number({ min: 0, max: 1, integer: false }),
  FEDERATION_INDEX_URL: web,
} as const satisfies Record<string, z.ZodType>;

/** What the values in the templates look like. A public site that uses one has a secret everybody can look up. */
const TEMPLATE_SECRET = /^(change-?me|(replace|generate|your|ci|test|devlogia|devportal|sandbox)[-_])/i;
const SECRETS = [
  "AUTH_SECRET",
  "NEXTAUTH_SECRET",
  "CRON_SECRET",
  "WEBHOOKS_SIGNING_SECRET",
  "WEBHOOK_SIGNING_KEY",
  "INTERNAL_REQUEST_SECRET",
  "METRICS_API_KEY",
];

const isLocalUrl = (value: string | undefined) =>
  !value || !URL.canParse(value) || ["localhost", "127.0.0.1", "[::1]", "0.0.0.0"].includes(new URL(value).hostname);

/** Needed in addition when a provider is chosen. */
const REQUIREMENTS: ReadonlyArray<{ readonly when: readonly [name: string, value: string]; readonly needs: readonly string[] }> = [
  { when: ["BILLING_PROVIDER", "stripe"], needs: ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"] },
  { when: ["EMAIL_PROVIDER", "resend"], needs: ["RESEND_API_KEY", "EMAIL_FROM"] },
  { when: ["STORAGE_DRIVER", "s3"], needs: ["S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] },
  { when: ["STORAGE_DRIVER", "supabase"], needs: ["SUPABASE_URL", "SUPABASE_SECRET_KEY", "SUPABASE_STORAGE_BUCKET"] },
  { when: ["NEWSLETTER_PROVIDER", "buttondown"], needs: ["BUTTONDOWN_API_KEY"] },
  { when: ["NEWSLETTER_PROVIDER", "resend"], needs: ["RESEND_API_KEY", "RESEND_AUDIENCE_ID"] },
  { when: ["ANALYTICS_PROVIDER", "umami"], needs: ["ANALYTICS_SCRIPT_URL", "ANALYTICS_WEBSITE_ID"] },
];

export function checkEnvironment(env: Environment): EnvReport {
  const errors: EnvProblem[] = [];
  const warnings: EnvProblem[] = [];
  // An empty value in a template means "not set".
  const read = (name: string) => env[name]?.trim() || undefined;

  for (const [name, schema] of Object.entries(ENV_SCHEMA)) {
    const value = read(name);
    const result = value === undefined ? null : schema.safeParse(value);
    if (result && !result.success) {
      errors.push({ name, message: result.error.issues[0].message });
    }
  }
  for (const { when, needs } of REQUIREMENTS) {
    const [name, value] = when;
    if (read(name)?.toLowerCase() === value) {
      for (const needed of needs.filter((entry) => !read(entry))) {
        errors.push({ name: needed, message: `is required when ${name} is ${value}` });
      }
    }
  }

  const databaseUrl = read("DATABASE_URL");
  if (!databaseUrl || databaseUrl.startsWith("fake://")) {
    errors.push({ name: "DATABASE_URL", message: "is required, for example mysql://user:password@host:3306/devlogia" });
  } else if (!/^(mysql:\/\/|file:)/.test(databaseUrl)) {
    errors.push({ name: "DATABASE_URL", message: "must start with mysql:// (or file: for local SQLite)" });
  } else if (databaseUrl.startsWith("mysql:") && !URL.canParse(databaseUrl)) {
    errors.push({ name: "DATABASE_URL", message: "is no valid address. In a password, write / as %2F, @ as %40, # as %23 and ? as %3F, or use one with letters and digits only" });
  }
  if (read("REDIS_REQUIRED") === "true" && !read("REDIS_URL") && !read("RATE_LIMIT_REDIS_URL")) {
    errors.push({ name: "REDIS_URL", message: "is required when REDIS_REQUIRED is true" });
  }

  const authSecret = read("AUTH_SECRET") ?? read("NEXTAUTH_SECRET");
  if (!authSecret) {
    errors.push({ name: "NEXTAUTH_SECRET", message: "is required. Create one with: openssl rand -base64 48" });
  }
  if (!read("NEXTAUTH_URL")) {
    errors.push({ name: "NEXTAUTH_URL", message: "is required: the public address of the site" });
  }

  // A production build on a developer's machine or in CI may use the values from the templates.
  const isPublic = !isLocalUrl(read("NEXTAUTH_URL"));
  const weak = isPublic ? errors : warnings;
  if (authSecret && authSecret.length < 32) {
    weak.push({ name: read("AUTH_SECRET") ? "AUTH_SECRET" : "NEXTAUTH_SECRET", message: "must have at least 32 characters" });
  }
  for (const name of SECRETS) {
    if (TEMPLATE_SECRET.test(read(name) ?? "")) {
      weak.push({ name, message: "still has the value from the template" });
    }
  }

  if (isPublic) {
    if (read("NEXTAUTH_URL")?.startsWith("http://")) {
      errors.push({ name: "NEXTAUTH_URL", message: "must use https, otherwise session cookies travel unencrypted" });
    }
    if (isLocalUrl(read("NEXT_PUBLIC_APP_URL") ?? read("NEXTAUTH_URL"))) {
      errors.push({ name: "NEXT_PUBLIC_APP_URL", message: "points to this machine, so links in feeds and emails would not work" });
    }
    const recommendations: ReadonlyArray<[isMissing: boolean, name: string, message: string]> = [
      [!read("CRON_SECRET"), "CRON_SECRET", "is not set, so scheduled posts, webhooks and email retries do not run"],
      [
        !read("DATA_ENCRYPTION_KEY") && !read("AUDIT_ENCRYPTION_KEY"),
        "DATA_ENCRYPTION_KEY",
        "is not set. Two-factor secrets then depend on the auth secret, which can never be changed",
      ],
      [
        !read("EMAIL_PROVIDER") && !(read("RESEND_API_KEY") && read("EMAIL_FROM")),
        "EMAIL_PROVIDER",
        "is not set, so invites and password resets are not sent",
      ],
      [!read("REDIS_URL") && !read("RATE_LIMIT_REDIS_URL"), "REDIS_URL", "is not set, so each server counts rate limits on its own"],
      [
        (read("WEBHOOKS_OUTBOUND_URLS") ?? "[]") !== "[]" && !read("WEBHOOKS_SIGNING_SECRET"),
        "WEBHOOKS_SIGNING_SECRET",
        "is not set, so no webhook is sent",
      ],
    ];
    warnings.push(...recommendations.filter(([isMissing]) => isMissing).map(([, name, message]) => ({ name, message })));
  }
  return { errors, warnings };
}

export function formatProblems(title: string, problems: readonly EnvProblem[]) {
  return [title, ...problems.map(({ name, message }) => `  - ${name} ${message}`)].join("\n");
}

/** Takes away spaces around values, which are easy to copy by accident and hard to see. The check ignores them too. */
export function trimEnvironment(env: Record<string, string | undefined> = process.env) {
  for (const [name, value] of Object.entries(env)) {
    if (value && value !== value.trim()) {
      env[name] = value.trim();
    }
  }
}

/** Called by `instrumentation.ts`. Values never appear in the output, because many are secret. */
export function validateEnvironment(env: Environment = process.env, exit: (code: number) => void = process.exit) {
  const { errors, warnings } = checkEnvironment(env);
  if (warnings.length > 0) {
    process.stderr.write(`${formatProblems("Environment warnings:", warnings)}\n`);
  }
  if (errors.length === 0) {
    return;
  }
  const isProduction = env.NODE_ENV === "production";
  const title = isProduction ? "The server cannot start. Fix these environment variables:" : "Environment problems:";
  // Plain text, because a person reads this while the server does not start.
  process.stderr.write(`${formatProblems(title, errors)}\nSee .env.example for an explanation of each variable.\n`);
  if (isProduction) {
    exit(1);
  }
}
