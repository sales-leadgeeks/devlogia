/** Set by `instrumentation-client.ts` when Sentry is configured. */
let report: ((error: unknown) => void) | null = null;

export function setClientReporter(reporter: (error: unknown) => void) {
  report = reporter;
}

/** For errors that a page has caught to show something better. The browser reports the others by itself. */
export function reportClientError(error: Error & { readonly digest?: string }) {
  console.error(error);
  // An error with a digest happened on the server, which has reported it with all details.
  if (!error.digest) {
    report?.(error);
  }
}
