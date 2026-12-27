import { expect, test } from "vitest";

import { toMdx } from "@/lib/markdown/convert";

const repaired = (source: string) => toMdx(source).contentMdx;

test("one sign that MDX does not know changes nothing else in the article", () => {
  const callout = '<Callout type="warning" title="Careful">\nDo **not** do this.\n</Callout>';
  const rest = `${callout}\n\n<details>\n<summary>More</summary>\n\nPress <kbd>Ctrl</kbd>, H<sub>2</sub>O and _this_ stay.\n\n</details>\n\n* a\n* b`;
  for (const [trigger, expected] of [
    ["one<br>two", "one<br />two"],
    ["Use Array<string> here", "Use Array\\<string> here"],
    ["![a <x> b](/uploads/a.png)", "![a \\<x> b](/uploads/a.png)"],
    ["<https://example.com/a?b=1&c=2>", "[https://example.com/a?b=1&c=2](https://example.com/a?b=1&c=2)"],
    ["before <!-- hidden --> after", "before  after"],
    ["a < b, <3 and {{ name }}", "a \\< b, \\<3 and \\{\\{ name \\}\\}"],
    ["<b>never closed", "\\<b>never closed"],
    ["never opened</i>", "never opened\\</i>"],
    ["<IMG SRC=/a.png WIDTH=20><script>alert(1)</script>", '<img SRC="/a.png" WIDTH="20" />\\<script>alert(1)\\</script>'],
  ]) {
    expect(repaired(`${trigger}\n\n${rest}`), trigger).toBe(`${expected}\n\n${rest}`);
  }
});

test("code stays code, also the kind that is only indented", () => {
  expect(repaired("a<br>\n\n`<br>`\n\n```html\n<br>\n```")).toBe("a<br />\n\n`<br>`\n\n```html\n<br>\n```");
  expect(repaired("Text\n\n    if (a < 2) {}\n\n- item\n\n      { b }")).toBe("Text\n\n```\nif (a < 2) {}\n```\n\n- item\n\n  ```\n  { b }\n  ```");
});

test("a text full of elements that are never closed takes no minutes", () => {
  const started = performance.now();
  expect(repaired("<a>".repeat(5_000))).toContain("\\<a>");
  expect(performance.now() - started).toBeLessThan(5_000);
});
