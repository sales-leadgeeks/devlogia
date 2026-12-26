import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "vitest";

import { detectFileType } from "@/lib/media/file-type";

test("the pictures that come with the site are pictures", () => {
  const files = readdirSync("public", { recursive: true, encoding: "utf8" }).filter((name) => /\.(png|jpe?g|webp)$/.test(name) && !name.startsWith("uploads"));
  expect(files).toContain("og-default.png");
  const wrong = files.filter((name) => detectFileType(readFileSync(path.join("public", name)))?.mimeType.startsWith("image/") !== true);
  expect(wrong).toEqual([]);
});
