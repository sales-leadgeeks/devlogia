import { expect, test } from "vitest";

import { MAX_RENDER_MS, renderCost } from "@/lib/markdown/cost";
import { contentSchema } from "@/lib/validations/common";

const paragraph = "The quick brown fox jumps over the lazy dog, and then it writes `code` with **care** about [links](https://example.com). ".repeat(4);

test.each([
  ["a very long article", `${paragraph}\n\n`.repeat(600)],
  ["a table with 1,000 rows", `| a | b | c |\n| --- | :-: | --- |\n${"| *a* | [b](/c) | `d_e_f` |\n".repeat(1000)}`],
  ["a long listing in a fence", `\`\`\`json\n${'{ "a_b": [1, 2, "*"], "c": { "d": [] } },\n'.repeat(6000)}\`\`\`\n`],
  ["a nested list", Array.from({ length: 12 }, (_, level) => `${"  ".repeat(level)}- item`).join("\n")],
  ["a long line of dashes", `Title\n${"-".repeat(400)}\n\n${"=".repeat(400)}`],
])("%s is fine", (_name, text) => {
  expect(renderCost(text)).toBeLessThan(MAX_RENDER_MS);
  expect(contentSchema.safeParse(text).success).toBe(true);
});

// Each of these blocked the server for 6 seconds to 5 minutes.
test.each([
  ["emphasis that never ends", "*a".repeat(40_000)],
  ["references", "[a][b] ".repeat(40_000)],
  ["stars inside stars", `${"*".repeat(30_000)}a${"*".repeat(30_000)}`],
  ["elements that are never closed", "<a>".repeat(30_000)],
  ["comments that are never closed", `x ${"<!--".repeat(20_000)}`],
  ["quotes inside quotes", "> ".repeat(2_000)],
  ["lists inside lists", Array.from({ length: 400 }, (_, level) => `${"  ".repeat(level)}- a`).join("\n")],
  ["braces inside braces", "{".repeat(8_000) + "}".repeat(8_000)],
  ["a table with 60,000 columns", `${"|a".repeat(60_000)}\n${"|-".repeat(60_000)}`],
  ["signs behind a fence that is none", `\`\`\`a\`b\n${"*a".repeat(40_000)}`],
])("%s are refused before they are read", (_name, text) => {
  const started = performance.now();
  expect(contentSchema.safeParse(text).success).toBe(false);
  expect(performance.now() - started).toBeLessThan(500);
});
