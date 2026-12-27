import { createHash } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import type { RenderedEmail } from "@/lib/email/message";
import { logger } from "@/lib/logger";

export type OutgoingEmail = RenderedEmail & {
  /** The same for every attempt, so that a provider can drop duplicates. */
  readonly id: string;
  readonly to: string;
};

export type EmailResult = { readonly ok: boolean; readonly error: string | null; readonly isPermanent?: boolean };
export type EmailTransport = {
  readonly name: string;
  send(email: OutgoingEmail): Promise<EmailResult>;
  /** Sends up to `MAX_BATCH` emails in one request. The results are in the same order. */
  sendBatch(emails: readonly OutgoingEmail[]): Promise<EmailResult[]>;
};

export const MAX_BATCH = 100;

const TIMEOUT_MS = 15_000;

function resendTransport(apiKey: string, from: string): EmailTransport {
  return {
    name: "resend",
    async send({ id, to, subject, text, html, headers }) {
      let response: Response;
      try {
        response = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "Idempotency-Key": id,
          },
          body: JSON.stringify({ from, to: [to], subject, text, html, headers }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        return { ok: false, error: "The email provider could not be reached" };
      }
      if (response.ok) {
        return { ok: true, error: null };
      }
      const body = (await response.json().catch(() => null)) as { message?: unknown } | null;
      const reason = typeof body?.message === "string" ? `: ${body.message}` : "";
      return {
        ok: false,
        error: `Resend answered ${response.status}${reason}`,
        // A refused address stays refused. Wrong keys, limits and outages can be fixed in the meantime.
        isPermanent: response.status === 400 || response.status === 422,
      };
    },
    async sendBatch(emails) {
      const all = (result: EmailResult) => emails.map(() => result);
      let response: Response;
      try {
        response = await fetch("https://api.resend.com/emails/batch", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            // A repeated batch has the same emails in the same order, and so the same key. Then nobody gets it twice.
            "Idempotency-Key": createHash("sha256").update(emails.map(({ id }) => id).join()).digest("hex"),
            // One wrong address must not hold up the other 99.
            "x-batch-validation": "permissive",
          },
          body: JSON.stringify(emails.map(({ to, subject, text, html, headers }) => ({ from, to: [to], subject, text, html, headers }))),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        return all({ ok: false, error: "The email provider could not be reached" });
      }
      const body = (await response.json().catch(() => null)) as {
        message?: unknown;
        errors?: ReadonlyArray<{ index: number; message: string }>;
      } | null;
      if (!response.ok) {
        return all({ ok: false, error: `Resend answered ${response.status}${typeof body?.message === "string" ? `: ${body.message}` : ""}` });
      }
      const refused = new Map((body?.errors ?? []).map(({ index, message }) => [index, message]));
      return emails.map((_, index) =>
        refused.has(index) ? { ok: false, error: `Resend refused it: ${refused.get(index)}`, isPermanent: true } : { ok: true, error: null },
      );
    },
  };
}

/**
 * For local development and tests: nothing leaves the machine. The message goes to the log and, with
 * `EMAIL_LOG_DIR`, to a JSON file per message.
 */
function logTransport(): EmailTransport {
  const transport: EmailTransport = {
    name: "log",
    sendBatch: (emails) => Promise.all(emails.map((email) => transport.send(email))),
    async send({ id, to, subject, text, headers }) {
      logger.info({ to, subject, text }, "Email (not sent, EMAIL_PROVIDER is log)");
      const directory = process.env.EMAIL_LOG_DIR;
      if (directory) {
        const target = path.resolve(/* turbopackIgnore: true */ process.cwd(), directory);
        await mkdir(target, { recursive: true });
        const content = JSON.stringify({ id, to, subject, text, headers, sentAt: new Date().toISOString() }, null, 2);
        // Written under another name first, so that nobody reads half a message.
        const file = path.join(target, `${Date.now()}-${id}`);
        await writeFile(`${file}.tmp`, content);
        await rename(`${file}.tmp`, `${file}.json`);
      }
      return { ok: true, error: null };
    },
  };
  return transport;
}

/**
 * The configured transport. Null in production without a provider: writing sign-in links to a log
 * there would be worse than not sending them.
 */
export function emailTransport(): EmailTransport | null {
  const { EMAIL_PROVIDER, RESEND_API_KEY, EMAIL_FROM } = process.env;
  const provider = EMAIL_PROVIDER?.trim().toLowerCase() || (RESEND_API_KEY && EMAIL_FROM ? "resend" : "log");
  if (provider === "resend" && RESEND_API_KEY && EMAIL_FROM) {
    return resendTransport(RESEND_API_KEY, EMAIL_FROM);
  }
  const isExplicit = EMAIL_PROVIDER?.trim().toLowerCase() === "log";
  if (provider === "log" && (process.env.NODE_ENV !== "production" || isExplicit)) {
    return logTransport();
  }
  return null;
}

/** Whether people can expect an email. Without it, administrators pass links on by hand. */
export const isEmailEnabled = () => emailTransport() !== null;
