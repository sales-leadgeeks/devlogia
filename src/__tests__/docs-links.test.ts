import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8").replace(/```[\s\S]*?```/g, "");

/** The way GitHub makes an address from a heading. */
const anchor = (heading: string) =>
  heading
    .replace(/^#+ /, "")
    .trim()
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
const anchorsOf = (file: string) => new Set(read(file).split("\n").filter((line) => /^#+ /.test(line)).map(anchor));

/** In an emergency nobody has time for a link that leads nowhere. */
it("links in the documentation lead to files and headings that exist", () => {
  const files = [
    ...readdirSync(ROOT).filter((file) => file.endsWith(".md")),
    ...readdirSync(path.join(ROOT, "docs"), { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".md")).map((file) => `docs/${file}`),
  ];
  const broken = files.flatMap((file) =>
    [...read(file).matchAll(/\]\(([^)\s]+)\)/g)].flatMap(([, link]) => {
      if (/^(https?|mailto):/.test(link)) {
        return [];
      }
      const [address, heading] = link.split("#");
      const target = address ? path.normalize(path.join(path.dirname(file), decodeURIComponent(address))) : file;
      const isFound = existsSync(path.join(ROOT, target)) && (!heading || !target.endsWith(".md") || anchorsOf(target).has(heading));
      return isFound ? [] : [`${file}: ${link}`];
    }),
  );
  expect(broken).toEqual([]);
});
