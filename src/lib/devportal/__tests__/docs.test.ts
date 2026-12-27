import { existsSync } from "node:fs";
import path from "node:path";

import { expect, test } from "vitest";

import { DevlogiaSDK } from "../../../../packages/sdk/src";
import { developerDocs } from "@/lib/devportal/docs";

const PAGES = path.join(process.cwd(), "src/app/[lang]");

test("every link in the developer docs leads somewhere", () => {
  const known = new Set(developerDocs.map(({ slug }) => `/developers/docs/${slug.join("/")}`));
  const links = developerDocs.flatMap(({ content }) => Array.from(content.matchAll(/\]\((\/[^)]+)\)/g), ([, link]) => link));
  expect(links.length).toBeGreaterThan(3);
  expect(links.filter((link) => !known.has(link) && !existsSync(path.join(PAGES, link, "page.tsx")))).toEqual([]);
});

test("the SDK has every method that its page names", () => {
  const sdk = new DevlogiaSDK({ baseUrl: "https://example.com" }) as unknown as Record<string, Record<string, unknown>>;
  const { content } = developerDocs.find(({ slug }) => slug.join("/") === "sdk")!;
  const lists = Array.from(content.matchAll(/^- \\?`(\w+)\\?`: ([\w, ]+)$/gm), ([, name, methods]) => [name, methods.split(", ")] as const).filter(([name]) => name in sdk);
  expect(lists.map(([name]) => name).sort()).toEqual(Object.keys(sdk).sort());
  for (const [name, methods] of lists) {
    const real = Object.getOwnPropertyNames(Object.getPrototypeOf(sdk[name])).filter((method) => method !== "constructor");
    expect(real.sort()).toEqual([...methods].sort());
  }
});
