import { describe, expect, test } from "vitest";

import { formatMoney, parseMoney, toDecimal } from "@/lib/billing/money";
import { splitPrice } from "@/lib/billing/split";

describe("splitPrice", () => {
  test("loses no cent", () => {
    for (const cents of [50, 99, 101, 12_345, 99_999]) {
      const { platformCents, authorCents } = splitPrice(cents, 0.15, true);
      expect(platformCents + authorCents).toBe(cents);
    }
    expect(splitPrice(12_345, 0.15, true)).toMatchObject({ platformCents: 1_852, authorCents: 10_493 });
  });

  test("the site keeps everything when there is nobody to pay", () => {
    expect(splitPrice(1_000, 0.15, false)).toMatchObject({ platformCents: 1_000, authorCents: 0, platformShare: 1 });
  });

  test("a share outside of 0 to 1 cannot turn payments around", () => {
    expect(splitPrice(1_000, 7, true).authorCents).toBe(0);
    expect(splitPrice(1_000, -1, true).platformCents).toBe(0);
  });
});

describe("money", () => {
  test("is written and read in the smallest unit of each currency", () => {
    expect([formatMoney(1_250, "usd"), formatMoney(1_250, "jpy")]).toEqual(["$12.50", "¥1,250"]);
    // Stripe counts rupiah in hundredths, although nobody writes them.
    expect(formatMoney(1_500_000, "idr").replace(/\s/, " ")).toBe("IDR 15,000");
    expect([parseMoney("15000", "idr"), toDecimal(1_500_000, "idr"), toDecimal(1_250, "jpy"), toDecimal(1_250, "kwd")]).toEqual([1_500_000, "15000.00", "1250", "1.250"]);
    expect([parseMoney("12.50", "usd"), parseMoney("12,5", "eur"), parseMoney("1250", "jpy")]).toEqual([1_250, 1_250, 1_250]);
    expect([parseMoney("", "usd"), parseMoney("ten", "usd"), parseMoney("10", "dollars")]).toEqual([null, null, null]);
  });
});
