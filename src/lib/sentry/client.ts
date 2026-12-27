import * as Sentry from "@sentry/nextjs";

import { sentryOptions } from "@/lib/sentry/options";

/** Errors only: no recording of what people do, and no measuring. */
export function startSentry(dsn: string) {
  Sentry.init({ ...sentryOptions(dsn), defaultIntegrations: false, integrations: [Sentry.globalHandlersIntegration(), Sentry.dedupeIntegration(), Sentry.linkedErrorsIntegration()] });
  return (error: unknown) => void Sentry.captureException(error);
}
