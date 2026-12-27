import pino, { type LoggerOptions } from "pino";

import { currentRequest, errorReporter } from "@/lib/logging/context";
import { logtailStream } from "@/lib/logging/logtail";
import { redact, redactText } from "@/lib/logging/redact";

const environment = process.env.NODE_ENV ?? "development";
const ERROR_LEVEL = 50;

export const loggerOptions = {
  level: process.env.LOG_LEVEL || (environment === "production" ? "info" : "debug"),
  base: { service: process.env.LOG_SERVICE_NAME || "devlogia", environment },
  timestamp: () => `,"ts":"${new Date().toISOString()}"`,
  // Errors are described by `redact`. Pino's own way would put the original message back.
  serializers: { err: (error: unknown) => error },
  mixin: () => ({ ...currentRequest() }),
  formatters: {
    level: (label) => ({ level: label }),
    log: (fields) => redact(fields) as Record<string, unknown>,
  },
  hooks: {
    /** Every logged error also goes to the error tracker, when there is one. */
    logMethod(args, method, level) {
      const [first, second] = args as [unknown, unknown];
      const message = [second, first].find((value) => typeof value === "string") as string | undefined;
      if (level >= ERROR_LEVEL) {
        const { err, ...details } = typeof first === "object" && first !== null ? (first as Record<string, unknown>) : {};
        errorReporter()?.(err, message ?? "Error", details);
      }
      const redacted = args.map((value: unknown) => (typeof value === "string" ? redactText(value) : value)) as typeof args;
      method.apply(this, redacted);
    },
  },
} satisfies LoggerOptions;

function createLogger() {
  const token = process.env.LOGTAIL_TOKEN;
  if (environment !== "production" || !token) {
    return pino(loggerOptions);
  }
  // Both, so that the logs of the platform are complete when Logtail does not answer. The streams
  // are used directly: a Pino worker could not find them in a bundled server.
  return pino(loggerOptions, pino.multistream([{ stream: process.stdout }, { stream: logtailStream(token, process.env.LOGTAIL_ENDPOINT) }]));
}

/** Structured logs as JSON lines. Personal data and secrets are removed on the way, see logging/redact.ts. */
export const logger = createLogger();
