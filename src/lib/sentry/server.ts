import * as Sentry from "@sentry/nextjs";

import { currentRequest, setErrorReporter } from "@/lib/logging/context";
import { redact } from "@/lib/logging/redact";
import { sentryOptions } from "@/lib/sentry/options";

/** From now on every `logger.error` is reported as well, see logger.ts. */
export function startSentry(dsn: string) {
  Sentry.init(sentryOptions(dsn));
  setErrorReporter((error, message, details) => {
    const { requestId, userId, method, path } = currentRequest() ?? {};
    Sentry.withScope((scope) => {
      scope.setTags({ requestId, method, path, ...(typeof details.job === "string" ? { job: details.job } : {}) });
      scope.setUser(userId ? { id: userId } : null);
      scope.setExtras({ message, ...(redact(details) as object) });
      if (error instanceof Error) {
        Sentry.captureException(error);
      } else {
        Sentry.captureMessage(message, "error");
      }
    });
  });
}
