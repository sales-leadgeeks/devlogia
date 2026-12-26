import { revalidatePath, revalidateTag } from "next/cache";

import { LOCALES } from "@/i18n/config";
import { CONTENT_TAG } from "@/lib/cms/cache-tag";

/**
 * Drops everything the public site has cached about posts and pages, and the pages at `paths`. Nothing
 * old is served in the meantime: an article somebody has just taken offline must be gone.
 *
 * Only call this from a route handler or server action: it needs a request scope.
 */
export function revalidateContent(paths: Iterable<string> = []) {
  revalidateTag(CONTENT_TAG, { expire: 0 });
  for (const path of paths) {
    // The router knows public pages by their language, English ones too.
    LOCALES.forEach((locale) => revalidatePath(`/${locale}${path}`));
  }
}
