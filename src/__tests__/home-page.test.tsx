import { render, screen } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { PostPage } from "@/lib/blog/queries";

const originalDatabaseUrl = process.env.DATABASE_URL;

vi.mock("@/lib/blog/queries", () => ({
  listPosts: async (): Promise<PostPage> => ({
    posts: [
      {
        id: "post_1",
        slug: "hello-world",
        title: "Hello World",
        summary: "Summary",
        publishedAt: "2024-01-01T00:00:00.000Z",
        minutes: 3,
        cover: null,
        tags: [],
        author: { name: null, slug: null },
      },
    ],
    total: 1,
    pageCount: 1,
  }),
}));

beforeAll(() => {
  process.env.DATABASE_URL = "postgresql://test-db";
});

afterAll(() => {
  process.env.DATABASE_URL = originalDatabaseUrl;
});

describe("HomePage", () => {
  it("renders published posts", async () => {
    const { default: HomePage } = await import("@/app/(public)/page");
    render(await HomePage());

    expect(
      screen.getByRole("heading", { name: /publish smarter\. grow faster\./i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Hello World" })).toHaveAttribute("href", "/blog/hello-world");
  });
});
