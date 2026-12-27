import { setClientReporter } from "@/lib/client/report-error";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn) {
  // Loaded only when it is used, because it is larger than everything else on a page.
  void import("@/lib/sentry/client").then(({ startSentry }) => setClientReporter(startSentry(dsn)));
}
