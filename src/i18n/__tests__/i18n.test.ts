import { describe, expect, test } from "vitest";

import { isEnglishOnly, localePath, splitLocale } from "@/i18n/config";
import { en, type MessageKey } from "@/i18n/messages/en";
import { id } from "@/i18n/messages/id";
import { createTranslator } from "@/i18n/translate";

const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

describe("dictionaries", () => {
  test("have the same texts with the same placeholders, and none is empty", () => {
    expect(Object.keys(id).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en) as MessageKey[]) {
      expect(placeholders(id[key]), key).toEqual(placeholders(en[key]));
      expect(id[key].trim(), key).not.toBe("");
    }
  });

  test("have both forms of every text with a number", () => {
    const keys = Object.keys(en);
    expect(keys.filter((key) => key.endsWith(".one")).map((key) => key.replace(/\.one$/, ".other"))).toEqual(
      expect.arrayContaining(keys.filter((key) => key.endsWith(".other"))),
    );
  });
});

describe("a translator", () => {
  const [english, indonesian] = [createTranslator("en", en), createTranslator("id", id)];

  test("fills in values and chooses the form for a number", () => {
    expect(english("blog.pageOf", { page: 2, pages: 5 })).toBe("Page 2 of 5");
    expect([english.count("blog.articles", 1), english.count("blog.articles", 1200)]).toEqual(["1 article", "1,200 articles"]);
    expect(indonesian.count("blog.articles", 1)).toBe("1 artikel");
    expect(english("blog.minutes", { minutes: 2 })).toBe("2 min read");
  });

  test("writes dates by the day in UTC", () => {
    expect(english.date("2024-01-01T23:30:00.000Z")).toBe("January 1, 2024");
    expect(indonesian.date("2024-01-01T23:30:00.000Z")).toBe("1 Januari 2024");
    expect(indonesian.month(2024, 5)).toBe("Mei 2024");
  });
});

test("addresses have a prefix in every language but English", () => {
  expect([localePath("en", "/blog"), localePath("id", "/blog"), localePath("id", "/")]).toEqual(["/blog", "/id/blog", "/id"]);
  expect(splitLocale("/id/blog/a")).toEqual({ locale: "id", path: "/blog/a" });
  expect(splitLocale("/id")).toEqual({ locale: "id", path: "/" });
  expect(splitLocale("/ideas")).toEqual({ locale: null, path: "/ideas" });
  expect([isEnglishOnly("/developers/docs"), isEnglishOnly("/developersx")]).toEqual([true, false]);
});
