import { AsyncLocalStorage } from "node:async_hooks";

export type RequestInfo = {
  readonly requestId: string;
  readonly method: string;
  /** Without the query string, which may contain a token. */
  readonly path: string;
  /** Set once the caller is known. An ID says nothing about a person without the database. */
  userId?: string;
};

/** Sends an error to a service such as Sentry. */
export type ErrorReporter = (error: unknown, message: string, details: Record<string, unknown>) => void;

type Shared = { readonly requests: AsyncLocalStorage<RequestInfo>; reporter: ErrorReporter | null };

/** Next.js bundles routes and `instrumentation.ts` apart, so a variable of this module would exist several times. */
const shared = ((globalThis as { __devlogiaLogging?: Shared }).__devlogiaLogging ??= { requests: new AsyncLocalStorage(), reporter: null });

export const currentRequest = () => shared.requests.getStore();

/** Everything that is logged while `work` runs names this request. */
export const withRequest = <T>(info: RequestInfo, work: () => T): T => shared.requests.run(info, work);

export function setErrorReporter(reporter: ErrorReporter | null) {
  shared.reporter = reporter;
}

export const errorReporter = () => shared.reporter;
