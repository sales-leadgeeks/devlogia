import { revalidatePath } from "next/cache";

/**
 * Drops the cached public pages that show a post. A slug visited before its post went live is
 * cached as a 404, so publishing must clear it instead of waiting for the ISR window.
 *
 * Only call this from a route handler or server action: `revalidatePath` needs a request scope.
 */
export function revalidatePostPages(slugs: readonly string[]) {
  if (slugs.length === 0) {
    return;
  }

  for (const slug of new Set(slugs)) {
    revalidatePath(`/blog/${slug}`);
  }
  revalidatePath("/blog");
  revalidatePath("/");
}
