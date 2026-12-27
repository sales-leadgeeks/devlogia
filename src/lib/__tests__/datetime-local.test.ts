import { afterEach, describe, expect, test } from "vitest";

import { describeTimeZone, fromDateTimeLocalValue, toDateTimeLocalValue } from "@/lib/datetime-local";

const originalTimeZone = process.env.TZ;

function useTimeZone(zone: string) {
  process.env.TZ = zone;
}

afterEach(() => {
  if (originalTimeZone === undefined) {
    delete process.env.TZ;
  } else {
    process.env.TZ = originalTimeZone;
  }
});

describe("datetime-local conversions", () => {
  test.each([
    ["UTC", "2026-07-11T12:00"],
    ["Asia/Jakarta", "2026-07-11T19:00"],
    ["America/New_York", "2026-07-11T08:00"],
    ["Asia/Kathmandu", "2026-07-11T17:45"],
  ])("shows %s wall-clock time and round-trips to the same instant", (zone, expected) => {
    useTimeZone(zone);

    expect(toDateTimeLocalValue("2026-07-11T12:00:00.000Z")).toBe(expected);
    expect(fromDateTimeLocalValue(expected)).toBe("2026-07-11T12:00:00.000Z");
  });

  test("uses the offset in force on the chosen date, not today's", () => {
    useTimeZone("America/New_York");

    expect(toDateTimeLocalValue("2026-01-15T12:00:00.000Z")).toBe("2026-01-15T07:00");
    expect(toDateTimeLocalValue("2026-07-15T12:00:00.000Z")).toBe("2026-07-15T08:00");
    expect(describeTimeZone("2026-01-15T12:00:00.000Z")).toBe("America/New_York (GMT-5)");
    expect(describeTimeZone("2026-07-15T12:00:00.000Z")).toBe("America/New_York (GMT-4)");
  });

  test("treats empty, partial and invalid values as unset", () => {
    expect(toDateTimeLocalValue(null)).toBe("");
    expect(toDateTimeLocalValue("not a date")).toBe("");
    expect(fromDateTimeLocalValue("")).toBeNull();
    expect(fromDateTimeLocalValue("2026-07-11")).toBeNull();
    expect(fromDateTimeLocalValue("2026-13-45T99:99")).toBeNull();
  });
});
