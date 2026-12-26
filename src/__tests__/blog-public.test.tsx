import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PostCard, PublicPost } from "@/lib/blog/queries";

const prisma = { name: "Prisma", slug: "prisma" };

const card = (slug: string, title: string): PostCard => ({
  id: `post_${slug}`,
  slug,
  title,
  summary: `About ${title}`,
  publishedAt: "2024-02-15T12:00:00.000Z",
  minutes: 4,
  cover: null,
  tags: [prisma],
  author: { name: "Ann Author", slug: "ann" },
  locale: "en",
});

const main = card("prisma-main", "Prisma deployment guide");
const related = card("prisma-related", "Prisma search playbook");
const article: PublicPost = {
  ...main,
  contentMdx: "# Prisma",
  updatedAt: "2024-02-16T12:00:00.000Z",
  seoTitle: null,
  seoDescription: null,
  canonicalUrl: null,
  ogImageUrl: null,
  authorBio: "Writes about databases.",
  authorAvatarUrl: null,
  series: { slug: "databases", title: "Databases", parts: [{ slug: "prisma-main", title: main.title, part: 1 }, { slug: "prisma-related", title: related.title, part: 2 }] },
  images: [],
  locales: ["en"],
};

const queries = vi.hoisted(() => ({
  listPosts: vi.fn(),
  listTags: vi.fn(),
  listArchiveMonths: vi.fn(),
  listSeries: vi.fn(),
  getPost: vi.fn(),
  listRelatedPosts: vi.fn(),
}));
const searchPosts = vi.hoisted(() => vi.fn());

vi.mock("@/lib/blog/queries", () => queries);
vi.mock("@/lib/search/posts", () => ({ searchPosts }));
vi.mock("@/lib/prisma", () => ({ isDatabaseEnabled: true, prisma: {} }));
vi.mock("@/lib/mdx", () => ({ renderArticle: async () => ({ content: <div>Rendered MDX body</div>, headings: [] }) }));
vi.mock("@/components/feedback-form", () => ({ FeedbackForm: () => null }));
vi.mock("@/components/blog/comment-section", () => ({ CommentSection: () => null }));
vi.mock("@/components/blog/post-reactions", () => ({ PostReactions: () => null }));
vi.mock("@/components/blog/bookmark-button", () => ({ BookmarkButton: () => null }));
vi.mock("@/components/personalization/PersonalizedFeedSection", () => ({ PersonalizedFeedSection: () => null }));

beforeEach(() => {
  queries.listPosts.mockResolvedValue({ posts: [main, related], total: 2, pageCount: 1 });
  queries.listTags.mockResolvedValue([{ ...prisma, count: 2 }]);
  queries.listArchiveMonths.mockResolvedValue([{ year: 2024, month: 2, count: 2 }]);
  queries.listSeries.mockResolvedValue([]);
  queries.getPost.mockResolvedValue(article);
  queries.listRelatedPosts.mockResolvedValue([related]);
});

describe("public blog discovery", () => {
  it("links the journal to its topics and months", async () => {
    const { default: BlogPage } = await import("@/app/[lang]/blog/page");
    const { BlogIndex } = await import("@/components/blog/blog-index");
    expect(BlogPage().type).toBe(BlogIndex);
    render(await BlogIndex({ page: 1 }));

    expect(screen.getByRole("link", { name: "Prisma" })).toHaveAttribute("href", "/blog/tags/prisma");
    expect(screen.getByRole("link", { name: "February 2024" })).toHaveAttribute("href", "/blog/archive/2024/02");
    expect(screen.queryByRole("navigation", { name: "Pagination" })).not.toBeInTheDocument();
  });

  it("renders tag archive breadcrumbs", async () => {
    const { default: TagPage } = await import("@/app/[lang]/blog/tags/[slug]/page");
    const { TagPosts } = await import("@/components/blog/tag-posts");
    const page = await TagPage({ params: Promise.resolve({ slug: "prisma" }) });
    expect(page.props).toEqual({ slug: "prisma", page: 1 });
    render(await TagPosts(page.props));

    expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent("Journal");
    expect(screen.getByRole("heading", { level: 1, name: "Prisma" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: main.title })).toHaveAttribute("href", "/blog/prisma-main");
  });

  it("renders related posts, the author and the place in the series", async () => {
    const { default: BlogPostPage } = await import("@/app/[lang]/blog/[slug]/page");
    render(await BlogPostPage({ params: Promise.resolve({ slug: "prisma-main" }) }));

    const region = screen.getByRole("region", { name: "Related articles" });
    expect(within(region).getByRole("link", { name: "Prisma search playbook" })).toHaveAttribute("href", "/blog/prisma-related");
    expect(screen.getAllByRole("link", { name: "Ann Author" })[0]).toHaveAttribute("href", "/blog/authors/ann");
    const series = screen.getByRole("navigation", { name: "Series: Databases" });
    expect(series).toHaveTextContent("Part 1 of 2");
    expect(within(series).getByRole("link", { name: /Next part/ })).toHaveAttribute("href", "/blog/prisma-related");
  });
});

describe("search page", () => {
  const open = async (params: Record<string, string>) => {
    const { default: SearchPage } = await import("@/app/[lang]/search/page");
    render(await SearchPage({ searchParams: Promise.resolve(params) }));
  };

  it("says what was not found and offers to drop the filters", async () => {
    searchPosts.mockResolvedValue({ query: "missing", correctedQuery: null, results: [], nextCursor: null });
    await open({ q: "missing", tag: "prisma" });

    expect(screen.getByRole("status")).toHaveTextContent("Nothing matches “missing”.");
    expect(screen.getByRole("link", { name: "Search without filters" })).toHaveAttribute("href", "/search?q=missing");
  });

  it("marks matches, names the corrected spelling and links to the next page with all filters", async () => {
    searchPosts.mockResolvedValue({
      query: "prsima",
      correctedQuery: "prisma",
      results: [
        {
          ...main,
          coverUrl: null,
          score: 1,
          titleParts: [{ text: "Prisma", isMatch: true }, { text: " deployment guide", isMatch: false }],
          snippet: [{ text: "Text", isMatch: false }],
        },
      ],
      nextCursor: "abc",
    });
    await open({ q: "prsima", tag: "prisma", year: "2024", sort: "newest" });

    expect(searchPosts).toHaveBeenLastCalledWith(expect.objectContaining({ query: "prsima", tag: "prisma", year: 2024, sort: "newest" }));
    expect(screen.getByRole("status")).toHaveTextContent("These are results for “prisma”.");
    expect(screen.getByRole("link", { name: "Prisma deployment guide" }).querySelector("mark")).toHaveTextContent("Prisma");
    expect(screen.getByRole("link", { name: "More results" })).toHaveAttribute(
      "href",
      "/search?q=prsima&tag=prisma&year=2024&sort=newest&cursor=abc",
    );
  });

  it("starts with topics and ignores invalid parameters", async () => {
    searchPosts.mockClear();
    await open({ year: "abc" });
    expect(searchPosts).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Prisma" })).toHaveAttribute("href", "/blog/tags/prisma");
  });
});
