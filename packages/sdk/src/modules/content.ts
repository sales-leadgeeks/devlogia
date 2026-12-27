import type { HttpClient } from "../client";

export type PageOptions = { cursor?: string; limit?: number };

export type PostSummary = {
  id: string;
  title: string;
  slug: string;
  summary: string | null;
  publishedAt: string | null;
  updatedAt: string;
  url: string;
};

export type Post = {
  id: string;
  title: string;
  slug: string;
  summary: string | null;
  /** Markdown, with MDX components. */
  contentMdx: string;
  coverUrl: string | null;
  status: "DRAFT" | "IN_REVIEW" | "CHANGES_REQUESTED" | "APPROVED" | "PUBLISHED" | "SCHEDULED";
  /** The language it was written in. */
  locale: "en" | "id";
  tags: string[];
  publishedAt: string | null;
  updatedAt: string;
};

export type PostInput = {
  title?: string;
  slug?: string;
  contentMdx?: string;
  summary?: string | null;
  tags?: string[];
  coverUrl?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  locale?: "en" | "id";
  publishedAt?: string | null;
  /** Moves the post on, for example "submit" or "publish". What is allowed depends on the account of the key. */
  action?: string;
};

export type SearchOptions = PageOptions & { q: string; tag?: string; year?: number; sort?: "relevance" | "newest"; locale?: "en" | "id" };
/** A text in pieces, so that the words that match can be marked. */
export type TextPart = { text: string; isMatch: boolean };
export type SearchResult = {
  id: string;
  slug: string;
  title: string;
  titleParts: TextPart[];
  summary: string | null;
  snippet: TextPart[];
  coverUrl: string | null;
  publishedAt: string | null;
  tags: Array<{ name: string; slug: string }>;
  score: number;
  /** The language of the title and the text. */
  locale: "en" | "id";
};
export type SearchAnswer = {
  query: string;
  /** Set when a different spelling was searched for. */
  correctedQuery: string | null;
  results: SearchResult[];
  nextCursor: string | null;
};

export class PostsModule {
  constructor(private readonly client: HttpClient) {}

  /** Published posts, the newest first. */
  list(options: PageOptions = {}) {
    return this.client.request<{ posts: PostSummary[]; nextCursor: string | null }>("GET", "/api/posts", { query: options });
  }

  /** Every published post. Asks for the next page when it is needed. */
  async *all(): AsyncGenerator<PostSummary> {
    let cursor: string | undefined;
    do {
      const { posts, nextCursor } = await this.list({ cursor });
      yield* posts;
      cursor = nextCursor ?? undefined;
    } while (cursor);
  }

  /** One post with its text. Drafts need the scope `posts:read` and an account that may see them. */
  async get(id: string) {
    return (await this.client.request<{ post: Post }>("GET", `/api/posts/${encodeURIComponent(id)}`)).post;
  }

  search(options: SearchOptions) {
    return this.client.request<SearchAnswer>("GET", "/api/posts/search", { query: options });
  }

  /** Creates a draft. Needs the scope `posts:write`. */
  async create(input: PostInput) {
    return (await this.client.request<{ post: Post }>("POST", "/api/posts", { body: input })).post;
  }

  /**
   * Saves a post. `expectedUpdatedAt` is the `updatedAt` of the version you changed; when somebody
   * saved in the meantime, the request fails with the code "conflict" and nothing is lost.
   */
  async update(id: string, input: PostInput & { title: string; slug: string; contentMdx: string; expectedUpdatedAt: string }) {
    return (await this.client.request<{ post: Post }>("PATCH", `/api/posts/${encodeURIComponent(id)}`, { body: input })).post;
  }
}

export type PageSummary = { id: string; title: string; slug: string; published: true; updatedAt: string; url: string };

export class PagesModule {
  constructor(private readonly client: HttpClient) {}

  /** Published pages, such as "About". */
  list(options: PageOptions = {}) {
    return this.client.request<{ pages: PageSummary[]; nextCursor: string | null }>("GET", "/api/pages", { query: options });
  }
}
