import { z } from "zod";

import { toLocale } from "@/i18n/config";
import { convertText, createPause } from "@/lib/import/texts";
import { embeddedHosts } from "@/lib/markdown/convert";
import { finishEntry, relinkEntries } from "@/lib/import/fields";
import { ImportFileError, type ImportContent, type ImportEntry } from "@/lib/import/types";

const id = z.union([z.string(), z.number()]).transform(String);
const text = z.string().nullish();

const dataSchema = z.object({
  posts: z.array(
    z.object({
      id,
      uuid: text,
      title: text,
      slug: text,
      html: text,
      plaintext: text,
      feature_image: text,
      type: text,
      /** Before Ghost 3. */
      page: z.union([z.boolean(), z.number()]).nullish(),
      status: text,
      visibility: text,
      published_at: z.union([z.string(), z.number()]).nullish(),
      custom_excerpt: text,
      canonical_url: text,
      meta_title: text,
      meta_description: text,
      author_id: id.nullish(),
      locale: text,
    }),
  ),
  posts_meta: z.array(z.object({ post_id: id, meta_title: text, meta_description: text })).nullish(),
  tags: z.array(z.object({ id, name: z.string(), visibility: text })).nullish(),
  posts_tags: z.array(z.object({ post_id: id, tag_id: id, sort_order: z.number().nullish() })).nullish(),
  users: z.array(z.object({ id, email: text })).nullish(),
  posts_authors: z.array(z.object({ post_id: id, author_id: id, sort_order: z.number().nullish() })).nullish(),
  settings: z.array(z.object({ key: z.string(), value: z.unknown() })).nullish(),
});

const wrapped = z.object({ data: dataSchema });
const fileSchema = z.union([z.object({ db: z.array(wrapped).min(1) }).transform(({ db }) => db[0].data), wrapped.transform(({ data }) => data)]);

const inOrder = <Row extends { sort_order?: number | null }>(rows: readonly Row[]) =>
  [...rows].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

/** Reads the JSON file that Ghost writes under Settings, Export. */
export async function readGhost(source: string, siteUrl: string | null): Promise<ImportContent> {
  let json: unknown;
  try {
    json = JSON.parse(source);
  } catch {
    throw new ImportFileError("The file is not complete. Export it from Ghost again.");
  }
  const parsed = fileSchema.safeParse(json);
  if (!parsed.success) {
    throw new ImportFileError("This is not an export of Ghost. In Ghost, choose Settings, Import/Export, Export.");
  }
  const { posts, posts_meta, tags, posts_tags, users, posts_authors, settings } = parsed.data;

  const base = siteUrl?.replace(/\/+$/, "") ?? null;
  if (!base && posts.some((post) => /__GHOST_URL__/.test(`${post.html}${post.feature_image}`))) {
    throw new ImportFileError("Pictures and links in this export need the address of the old site. Enter it above and upload the file again.");
  }
  // Ghost writes this instead of its own address.
  const resolve = (value: string) => value.replaceAll("__GHOST_URL__", base ?? "");
  const meta = new Map((posts_meta ?? []).map((row) => [row.post_id, row]));
  const tagNames = new Map((tags ?? []).filter((tag) => tag.visibility !== "internal" && !tag.name.startsWith("#")).map((tag) => [tag.id, tag.name]));
  const emails = new Map((users ?? []).map((user) => [user.id, user.email?.toLowerCase() ?? null]));
  const siteLocale = settings?.find(({ key }) => key === "locale" || key === "lang")?.value;

  const entries: ImportEntry[] = [];
  const pause = createPause();
  for (const post of posts) {
    await pause();
    const html = resolve(post.html ?? "");
    const { contentMdx, notes, needsLook } = convertText(html, "html");
    const hosts = embeddedHosts(html);
    const isMembersOnly = Boolean(post.visibility) && post.visibility !== "public";
    const authorId = inOrder((posts_authors ?? []).filter((row) => row.post_id === post.id))[0]?.author_id ?? post.author_id;
    const isPage = post.type === "page" || Boolean(post.page);
    const cover = post.feature_image ? resolve(post.feature_image) : null;
    const slug = post.slug ?? null;
    entries.push(
      finishEntry({
        kind: isPage ? "PAGE" : "POST",
        key: `ghost:${post.uuid ?? post.id}`.slice(0, 191),
        title: post.title === "(Untitled)" ? "" : (post.title ?? ""),
        slug,
        summary: post.custom_excerpt ?? null,
        contentMdx,
        coverUrl: cover,
        seoTitle: post.meta_title ?? meta.get(post.id)?.meta_title ?? null,
        seoDescription: post.meta_description ?? meta.get(post.id)?.meta_description ?? null,
        canonicalUrl: post.canonical_url ? resolve(post.canonical_url) : null,
        isPublished: (post.status === "published" || post.status === "sent") && !isMembersOnly && !needsLook,
        publishedAt: post.published_at ? new Date(post.published_at) : null,
        tags: inOrder((posts_tags ?? []).filter((row) => row.post_id === post.id)).flatMap((row) => tagNames.get(row.tag_id) ?? []),
        authorEmail: (authorId && emails.get(authorId)) || null,
        comments: [],
        locale: toLocale((post.locale ?? (typeof siteLocale === "string" ? siteLocale : "")).slice(0, 2).toLowerCase()),
        sourceUrl: base && slug ? `${base}/${slug}/` : null,
        notes: [
          ...notes,
          ...(isMembersOnly ? ["It was for members only, so it becomes a draft."] : []),
          ...(!post.html && (post.plaintext ?? "").trim() ? ["The export has no HTML for it. Copy the text by hand."] : []),
          ...(hosts.length > 0 ? [`Embedded content became a link: ${hosts.join(", ")}.`] : []),
        ],
      }),
    );
  }
  return { siteUrl: base, entries: relinkEntries(entries), files: [], notes: [] };
}

