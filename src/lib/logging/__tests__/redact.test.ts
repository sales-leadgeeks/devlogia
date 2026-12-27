import { Prisma } from "@prisma/client";
import { afterEach, describe, expect, test, vi } from "vitest";

import { errorReporter, setErrorReporter, withRequest } from "@/lib/logging/context";
import { redact, redactText } from "@/lib/logging/redact";

describe("redactText", () => {
  test.each([
    ["Mail to jane.doe+news@example.co.id failed", "Mail to [email] failed"],
    ["connect mysql://root:pa55@db:3306/site", "connect mysql://[hidden]@db:3306/site"],
    ["Authorization: Bearer abc.def-123", "Authorization: Bearer [hidden]"],
    ["GET /preview?id=4&token=abc123&x=1", "GET /preview?id=4&token=[hidden]&x=1"],
    ["https://site.example/reset#token=abc", "https://site.example/reset#token=[hidden]"],
    ["key devlogia_sk_0123456789abcdef and sk_test_12345678", "key [hidden] and [hidden]"],
    ["jwt eyJhbGciOi.eyJzdWIiOi.c2ln", "jwt [hidden]"],
    ["Nothing to hide at 12:30, see /api/posts/42", "Nothing to hide at 12:30, see /api/posts/42"],
  ])("%s", (text, expected) => {
    expect(redactText(text)).toBe(expected);
  });

  test("shortens endless texts", () => {
    expect(redactText("a".repeat(10_000)).length).toBeLessThan(4_100);
  });
});

describe("redact", () => {
  test("hides values by their name, and keeps counts", () => {
    expect(redact({ password: "x", apiKey: "y", headers: { cookie: "z", accept: "*/*" }, tokensUsed: 12, resetToken: "t", hasToken: true, note: null })).toEqual({
      password: "[hidden]",
      apiKey: "[hidden]",
      headers: { cookie: "[hidden]", accept: "*/*" },
      tokensUsed: 12,
      resetToken: "[hidden]",
      hasToken: true,
      note: null,
    });
  });

  test("an error keeps its place and its cause, but not the query of Prisma", () => {
    const query = 'Invalid `prisma.user.create()` invocation:\n\n{\n  data: { email: "jane@example.com", name: "Jane Doe" }\n}\n\nArgument `role` is missing.';
    const error = new Error("Could not invite jane@example.com", { cause: new Prisma.PrismaClientValidationError(query, { clientVersion: "6" }) });
    const result = redact({ err: error }) as { err: { message: string; stack: string; cause: { type: string; message: string } } };
    expect(result.err.message).toBe("Could not invite [email]");
    expect(result.err.stack).toContain("redact.test.ts");
    expect(result.err.cause).toMatchObject({ type: "PrismaClientValidationError", message: "Argument `role` is missing." });
    expect(JSON.stringify(result)).not.toMatch(/jane/i);
  });

  test("survives circles", () => {
    const circle: Record<string, unknown> = {};
    circle.self = circle;
    expect(JSON.stringify(redact(circle))).toContain("[…]");
  });
});

describe("logger", () => {
  afterEach(() => setErrorReporter(null));

  async function capture(work: (logger: import("pino").Logger) => void) {
    const { default: pino } = await vi.importActual<{ default: typeof import("pino") }>("../../../../node_modules/pino/pino.js");
    const { loggerOptions } = await import("@/lib/logger");
    const lines: string[] = [];
    work(pino({ ...loggerOptions, level: "debug" }, { write: (line: string) => void lines.push(line) }));
    return lines.map((line) => JSON.parse(line));
  }

  test("every line names its request and carries no personal data", async () => {
    const [line, outside] = await capture((logger) => {
      withRequest({ requestId: "req-1", method: "POST", path: "/api/x", userId: "u1" }, () => logger.info({ to: "jane@example.com" }, "Sent to jane@example.com"));
      logger.info("Start");
    });
    expect(line).toMatchObject({ level: "info", requestId: "req-1", method: "POST", path: "/api/x", userId: "u1", to: "[email]", msg: "Sent to [email]" });
    expect(outside).not.toHaveProperty("requestId");
  });

  test("errors go to the error tracker as well, warnings do not", async () => {
    const report = vi.fn();
    setErrorReporter(report);
    expect(errorReporter()).toBe(report);
    const error = new Error("Broken");
    const [line] = await capture((logger) => {
      logger.error({ err: error, job: "cleanup" }, "Job failed");
      logger.warn({ err: error }, "Again");
      logger.error("Only text");
    });
    expect(line).toMatchObject({ level: "error", msg: "Job failed", err: { type: "Error", message: "Broken" }, job: "cleanup" });
    expect(report.mock.calls).toEqual([
      [error, "Job failed", { job: "cleanup" }],
      [undefined, "Only text", {}],
    ]);
  });
});
