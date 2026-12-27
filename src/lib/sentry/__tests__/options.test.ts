import type { ErrorEvent } from "@sentry/nextjs";
import { expect, test } from "vitest";

import { sentryOptions } from "@/lib/sentry/options";

test("events lose everything about a person before they are sent", () => {
  const event = {
    type: undefined,
    message: "Failed for jane@example.com",
    user: { id: "u1", email: "jane@example.com", ip_address: "203.0.113.7" },
    request: { method: "GET", url: "https://site.example/preview?token=abc", headers: { cookie: "session=1" }, cookies: { session: "1" }, data: { name: "Jane" } },
    exception: { values: [{ type: "Error", value: "No user jane@example.com" }] },
    breadcrumbs: [{ category: "fetch", data: { url: "https://site.example/x?key=abc" } }],
    extra: { password: "x", job: "cleanup" },
    tags: { requestId: "r1" },
  } as ErrorEvent;
  expect(sentryOptions("http://key@localhost/1").beforeSend(event)).toEqual({
    type: undefined,
    message: "Failed for [email]",
    user: { id: "u1" },
    request: { method: "GET", url: "https://site.example/preview" },
    exception: { values: [{ type: "Error", value: "No user [email]" }] },
    breadcrumbs: [{ category: "fetch", data: { url: "https://site.example/x?key=[hidden]" } }],
    extra: { password: "[hidden]", job: "cleanup" },
    tags: { requestId: "r1" },
  });
});
