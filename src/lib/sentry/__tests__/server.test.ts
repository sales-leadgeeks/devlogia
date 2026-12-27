import { afterEach, expect, test, vi } from "vitest";

import { errorReporter, setErrorReporter, withRequest } from "@/lib/logging/context";
import { startSentry } from "@/lib/sentry/server";

const sentry = vi.hoisted(() => {
  const scope = { setTags: vi.fn(), setUser: vi.fn(), setExtras: vi.fn() };
  return { scope, init: vi.fn(), captureException: vi.fn(), captureMessage: vi.fn(), withScope: (work: (current: typeof scope) => void) => work(scope) };
});
vi.mock("@sentry/nextjs", () => sentry);

afterEach(() => setErrorReporter(null));

test("a logged error arrives with its request and without secrets", () => {
  startSentry("https://key@sentry.example/1");
  expect(sentry.init).toHaveBeenCalledWith(expect.objectContaining({ dsn: "https://key@sentry.example/1", sendDefaultPii: false }));

  const error = new Error("Broken");
  withRequest({ requestId: "r1", method: "POST", path: "/api/x", userId: "u1" }, () => errorReporter()!(error, "Failed", { job: "cleanup", password: "x" }));
  expect(sentry.captureException).toHaveBeenCalledWith(error);
  expect(sentry.scope.setTags).toHaveBeenCalledWith({ requestId: "r1", method: "POST", path: "/api/x", job: "cleanup" });
  expect(sentry.scope.setUser).toHaveBeenCalledWith({ id: "u1" });
  expect(sentry.scope.setExtras).toHaveBeenCalledWith({ message: "Failed", job: "cleanup", password: "[hidden]" });

  errorReporter()!(undefined, "Only a sentence", {});
  expect(sentry.captureMessage).toHaveBeenCalledWith("Only a sentence", "error");
  expect(sentry.scope.setUser).toHaveBeenLastCalledWith(null);
});
