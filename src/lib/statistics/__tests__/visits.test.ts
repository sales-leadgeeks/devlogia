import { describe, expect, test } from "vitest";

import { isCountable, readReferrer } from "@/lib/statistics/visits";

const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
const visit = (headers: Record<string, string>) => new Request("https://devlogia.test/api/visits", { headers: { "user-agent": FIREFOX, ...headers } });

describe("isCountable", () => {
  test.each([
    ["a browser", {}, true],
    ["a browser with other cookies", { cookie: "theme=dark" }, true],
    ["a search engine", { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" }, false],
    ["a script", { "user-agent": "python-requests/2.32" }, false],
    ["a browser without a name", { "user-agent": "" }, false],
    ["somebody who is signed in", { cookie: "a=b; __Secure-next-auth.session-token=x" }, false],
    ["a browser that asks not to be tracked", { dnt: "1" }, false],
    ["a browser with Global Privacy Control", { "sec-gpc": "1" }, false],
  ])("%s", (_, headers, expected) => {
    expect(isCountable(visit(headers))).toBe(expected);
  });
});

test.each([
  ["https://www.google.com/search?q=secret+words", "google.com"],
  ["https://l.facebook.com/x", "facebook.com"],
  ["https://news.ycombinator.com/item?id=1", "news.ycombinator.com"],
  ["http://localhost:3001/blog", null],
  ["javascript:alert(1)", null],
  ["android-app://com.google", null],
  ["not an address", null],
  ["", null],
  [null, null],
])("the referrer %s becomes %s: a name, never what somebody searched for", (referrer, expected) => {
  expect(readReferrer(referrer)).toBe(expected);
});
