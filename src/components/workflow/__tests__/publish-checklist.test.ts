import { describe, expect, it } from "vitest";

import { countImagesWithoutAlt, publishChecklist } from "@/components/workflow/publish-checklist";

const complete = {
  title: "A title",
  summary: "A summary that says in enough words what the reader is going to learn here.",
  contentMdx: "Text ![A chart](/a.png)",
  coverUrl: "/cover.png",
  tags: ["one"],
  seoTitle: "",
  seoDescription: "",
};
const open = (...args: Parameters<typeof publishChecklist>) =>
  publishChecklist(...args)
    .filter((item) => !item.isDone)
    .map((item) => item.id);

describe("publishChecklist", () => {
  it("has nothing to say about a complete post", () => expect(open("post", complete)).toEqual([]));

  it("names everything that is missing", () => {
    const empty = { title: " ", summary: "", contentMdx: "\n", coverUrl: "", tags: [], seoTitle: "", seoDescription: "" };
    expect(open("post", empty)).toEqual(["title", "content", "summary", "search-description", "cover", "tags"]);
    expect(open("page", empty)).toEqual(["title", "content"]);
  });

  it("prefers the SEO fields when it measures lengths", () => {
    expect(open("post", { ...complete, title: "x".repeat(80) })).toEqual(["search-title"]);
    expect(open("post", { ...complete, title: "x".repeat(80), seoTitle: "Short" })).toEqual([]);
  });

  it("finds images without a description, but not in code", () => {
    expect(countImagesWithoutAlt("![](/a.png) ![ ](/b.png) ![ok](/c.png) `![](/d.png)`\n```\n![](/e.png)\n```")).toBe(2);
    expect(open("post", { ...complete, contentMdx: "![](/a.png)" })).toEqual(["alt"]);
  });
});
