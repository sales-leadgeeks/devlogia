import { describe, expect, it } from "vitest";

import { withDerivedPublished } from "@/lib/cms/page-status";
import { readTransition } from "@/lib/cms/requests";
import { publiclyVisible, publiclyVisibleBetween } from "@/lib/cms/visibility";

const now = new Date("2026-10-04T10:00:00.000Z");
const earlier = new Date("2026-01-01T00:00:00.000Z");

describe("publiclyVisible", () => {
  it("filters to PUBLISHED content whose publish time has passed", () => {
    expect(publiclyVisible(now)).toEqual({ status: "PUBLISHED", publishedAt: { lte: now } });
  });

  it("never reaches past now when limited to a period", () => {
    const nextYear = new Date("2027-01-01T00:00:00.000Z");
    expect(publiclyVisibleBetween(earlier, nextYear, now).publishedAt).toEqual({ gte: earlier, lte: now });
    expect(publiclyVisibleBetween(earlier, now, nextYear).publishedAt).toEqual({ gte: earlier, lt: now });
  });
});

describe("readTransition", () => {
  it.each([
    ["DRAFT", true, "publish"],
    ["SCHEDULED", true, "publish"],
    ["PUBLISHED", true, null],
    ["PUBLISHED", false, "unpublish"],
    ["SCHEDULED", false, "unpublish"],
    ["DRAFT", false, null],
    ["IN_REVIEW", false, null],
  ] as const)("%s with published=%s means %s", (current, published, action) => {
    expect(readTransition(current, { published })?.action ?? null).toBe(action);
  });

  it("clears the date when a page is switched off", () => {
    expect(readTransition("PUBLISHED", { published: false })?.publishAt).toBeNull();
    expect(readTransition("PUBLISHED", { action: "unpublish" })?.publishAt).toBeUndefined();
  });

  it("maps a target status and rejects a contradicting action", () => {
    expect(readTransition("DRAFT", { status: "DRAFT" })).toBeNull();
    expect(readTransition("SCHEDULED", { status: "APPROVED" })?.action).toBe("unschedule");
    expect(() => readTransition("DRAFT", { status: "IN_REVIEW", action: "publish" })).toThrow(/contradict/);
  });
});

describe("withDerivedPublished", () => {
  it("derives published from status", () => {
    expect(withDerivedPublished({ id: "p", status: "PUBLISHED" as const })).toEqual({
      id: "p",
      status: "PUBLISHED",
      published: true,
    });
    expect(withDerivedPublished({ id: "p", status: "SCHEDULED" as const }).published).toBe(false);
  });
});
