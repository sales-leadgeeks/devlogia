import type { PostStatus } from "@prisma/client";

/** Adds the derived legacy `published` field kept for API and export compatibility. */
export function withDerivedPublished<T extends { readonly status: PostStatus }>(page: T): T & { published: boolean } {
  return { ...page, published: page.status === "PUBLISHED" };
}
