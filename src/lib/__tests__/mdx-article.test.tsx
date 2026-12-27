import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";

import { renderArticle } from "@/lib/mdx";

const load = async (source: string, options?: Parameters<typeof renderArticle>[1]) => {
  const { content, headings } = await renderArticle(source, options);
  return { headings, container: render(content).container };
};

describe("an article", () => {
  test("lists its headings with the ids they have on the page, also repeated and non-English ones", async () => {
    const { headings, container } = await load("## Größe `x`\n\n### Über uns\n\n## Größe `x`\n\n#### Too deep\n\n## 検索");
    expect(headings.map(({ text, level }) => [text, level])).toEqual([
      ["Größe x", 2],
      ["Über uns", 3],
      ["Größe x", 2],
      ["検索", 2],
    ]);
    expect(new Set(headings.map(({ id }) => id)).size).toBe(4);
    for (const { id, text } of headings) {
      expect(container.querySelector(`[id="${id}"]`)).toHaveTextContent(text);
    }
  });

  test("does not repeat the title and has no other main heading", async () => {
    await load("# My title\n\nText\n\n# Next part", { title: "My title" });
    expect(screen.queryByText("My title")).toBeNull();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "Next part" })).toBeInTheDocument();
  });

  test("lets wide tables scroll on their own, and says what is done in task lists", async () => {
    const { container } = await load("| A | B |\n| - | - |\n| 1 | 2 |\n\n- [x] Write **tests**\n  - [ ] Inner\n- [ ] Rest\n");
    const region = screen.getByRole("region", { name: "Table" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(region).toContainElement(screen.getByRole("table"));
    expect(screen.getAllByRole("checkbox").map((box) => box.getAttribute("aria-label"))).toEqual(["Write tests", "Inner", "Rest"]);
    expect(container.querySelector("table")!.parentElement).toBe(region);
  });

  test("has footnotes in its own language, and no link in their hidden heading", async () => {
    await load("Text[^1]\n\n[^1]: Sumber", { locale: "id" });
    const heading = screen.getByRole("heading", { name: "Catatan kaki" });
    expect(heading.querySelector("a")).toBeNull();
    expect(screen.getByRole("link", { name: "Kembali ke rujukan 1" })).toBeInTheDocument();
  });

  test("optimizes images it knows and shows the others as they are", async () => {
    const image = { url: "/uploads/a.png", width: 800, height: 400, blurDataUrl: null };
    await load("![Known](/uploads/a.png)\n\n![Other](https://example.com/b.png)", { images: [image] });
    const known = screen.getByRole("img", { name: "Known" });
    expect(known).toHaveAttribute("width", "800");
    expect(known).toHaveAttribute("height", "400");
    expect(known.getAttribute("srcset")).toContain("/_next/image?url=%2Fuploads%2Fa.png");
    expect(screen.getByRole("img", { name: "Other" })).toHaveAttribute("src", "https://example.com/b.png");
    expect(screen.getByRole("img", { name: "Other" })).not.toHaveAttribute("srcset");
  });
});
