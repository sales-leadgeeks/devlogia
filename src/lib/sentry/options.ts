import type { ErrorEvent } from "@sentry/nextjs";

import { redact, redactText } from "@/lib/logging/redact";

const share = (value: string | undefined) => Math.min(Math.max(Number(value) || 0, 0), 1);

/** Events carry the place of an error, the request ID and the ID of the account. Nothing about a person. */
function withoutPersonalData(event: ErrorEvent): ErrorEvent {
  const { request, user, exception, breadcrumbs, extra, message, ...rest } = event;
  return {
    ...rest,
    message: message ? redactText(message) : undefined,
    exception: exception?.values
      ? { values: exception.values.map((entry) => ({ ...entry, value: entry.value === undefined ? undefined : redactText(entry.value) })) }
      : exception,
    breadcrumbs: redact(breadcrumbs) as ErrorEvent["breadcrumbs"],
    extra: redact(extra) as ErrorEvent["extra"],
    request: request ? { method: request.method, url: request.url?.split(/[?#]/)[0] } : undefined,
    user: user?.id === undefined ? undefined : { id: user.id },
  };
}

export const sentryOptions = (dsn: string) => ({
  dsn,
  environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV,
  release: process.env.SENTRY_RELEASE || process.env.NEXT_PUBLIC_GIT_SHA,
  debug: process.env.SENTRY_DEBUG === "true",
  sendDefaultPii: false,
  tracesSampleRate: share(process.env.SENTRY_TRACES_SAMPLE_RATE),
  beforeSend: withoutPersonalData,
});
