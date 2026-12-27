import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";

import { renderArticle } from "@/lib/mdx";

const render = async (source: string) => renderToStaticMarkup((await renderArticle(source)).content);

test("a text that would block the server is shown as it is", async () => {
  // It came around the check when saving, for example before there was one.
  const source = `${"*a".repeat(40_000)}<script>alert(1)</script>`;
  const started = performance.now();
  const html = await render(source);
  expect(performance.now() - started).toBeLessThan(1_000);
  expect(html).toContain("*a*a*a");
  expect(html).not.toContain("<script>");
});

describe("texts with something MDX does not understand", () => {
  test.each([
    ["Hello {name} there", "Hello {name} there"],
    ["Hello {{ user.name }} there", "Hello {{ user.name }} there"],
    ["{% raw %} liquid", "{% raw %} liquid"],
    ["one <br> two", "one <br/> two"],
    ["An <div> that is never closed", "that is never closed"],
    ["a < b and 1 <2", "a &lt; b and 1 &lt;2"],
    ["Write to <mail@example.com>", "mail@example.com"],
  ])("%s is shown, not dropped and not an error", async (source, expected) => {
    expect(await render(source)).toContain(expected);
  });

  test("the rest of the article stays as it is", async () => {
    const html = await render("## Title\n\n{{ x.y }}\n\n```js\nconst a = { b: 1 };\n```\n\n| a |\n|---|\n| 1 |\n\n<Callout>Known</Callout>");
    expect(html).toMatch(/<h2 id="title">/);
    expect(html).toContain("{{ x.y }}");
    expect(html).toContain("const a = { b: 1 };");
    expect(html).toContain("<td>1</td>");
    expect(html).toContain('role="note"');
  });

  test("comments of the author stay invisible, and nothing dangerous gets through the repair", async () => {
    expect(await render("Text {/* note to self */}")).toBe("<p>Text </p>");
    const html = await render('<br> <img src=x onerror="alert(1)"> <script>alert(2)</script> <a href="javascript:alert(3)">x</a> {{ a.b }}');
    expect(html).not.toMatch(/<script|onerror|javascript:/);
  });
});
