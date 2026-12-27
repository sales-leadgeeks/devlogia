import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { renderMdx } from "@/lib/mdx";

/** Writers control MDX, and it is compiled on the server. It must never run as code there. */
describe("MDX from authors", () => {
  it.each([
    ["an expression", "Total: {1 + 1}"],
    ["process access", "{process.env.NEXTAUTH_SECRET}"],
    ["a constructor escape", '{"".constructor.constructor("return process")().env.PATH}'],
    ["an attribute expression", "<Callout title={process.env.PATH}>x</Callout>"],
    ["a spread", "<Callout {...process.env}>x</Callout>"],
    ["an export", "export const leaked = process.env.PATH\n\nText"],
    ["an import", 'import fs from "node:fs"\n\nText'],
  ])("does not evaluate %s", async (_name, source) => {
    process.env.NEXTAUTH_SECRET = "very-secret";
    let html = "";
    try {
      html = renderToStaticMarkup(await renderMdx(source));
    } catch {
      // Refusing the document is fine as well.
    }
    expect(html).not.toContain("very-secret");
    expect(html).not.toContain(process.env.PATH);
    expect(html).not.toContain("Total: 2");
  });

  it.each([
    '<a href="javascript:alert(1)">x</a>',
    '<a href=" java\tscript:alert(1)">x</a>',
    "[x](javascript:alert(1))",
    "[x](data:text/html,<script>alert(1)</script>)",
    '<img src="x" onError="alert(1)" />',
    "<script>alert(1)</script>",
    "<Script>alert(1)</Script>",
    '<div><iframe srcdoc="<script>alert(1)</script>"></iframe></div>',
    '<object data="javascript:alert(1)"></object>',
    '<svg><a xlinkHref="javascript:alert(1)"><text>x</text></a></svg>',
    '<form action="javascript:alert(1)"><button>x</button></form>',
  ])(
    "does not let %s reach readers",
    async (source) => {
      let html = "";
      try {
        html = renderToStaticMarkup(await renderMdx(source));
      } catch {
        // Refusing the document is fine as well.
      }
      expect(html).not.toMatch(/script:|data:|onerror|<script|srcdoc|<form|<svg/i);
    },
  );

  it("keeps what articles are made of", async () => {
    const html = renderToStaticMarkup(
      await renderMdx(
        [
          "## Title",
          "A [link](https://example.com), [mail](mailto:a@example.com), [here](/blog#top) and `code`.",
          '<Callout title="Note">Read **this**</Callout>',
          '<figure><img src="/uploads/a.png" alt="A" width="10" /><figcaption>Caption</figcaption></figure>',
          "<details><summary>More</summary>Hidden</details>",
          "| a | b |\n| - | - |\n| 1 | 2 |",
          "- [x] done",
          "<marquee>Old text</marquee>",
        ].join("\n\n"),
      ),
    );
    for (const part of [
      'id="title"',
      'href="https://example.com"',
      'href="mailto:a@example.com"',
      'href="/blog#top"',
      "<strong>this</strong>",
      'src="/uploads/a.png"',
      "<figcaption>",
      "<summary>",
      "<table>",
      'type="checkbox"',
      "Old text",
    ]) {
      expect(html).toContain(part);
    }
    expect(html).not.toContain("marquee");
  });
});
