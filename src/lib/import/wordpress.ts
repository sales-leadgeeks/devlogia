import { XMLParser } from "fast-xml-parser";

import { toLocale } from "@/i18n/config";
import { convertText, createPause } from "@/lib/import/texts";
import { embeddedHosts, htmlToText } from "@/lib/markdown/convert";
import { finishEntry, linkKey, relinkEntries } from "@/lib/import/fields";
import { ImportFileError, type ImportContent, type ImportedComment, type ImportEntry } from "@/lib/import/types";

type Text = string | number | { readonly "#text"?: string | number } | undefined;
type Category = { readonly "#text"?: string; readonly "@_domain"?: string; readonly "@_nicename"?: string };
type Item = Readonly<Record<string, Text>> & {
  readonly category?: readonly Category[];
  readonly "wp:postmeta"?: ReadonlyArray<Readonly<Record<string, Text>>>;
  readonly "wp:comment"?: ReadonlyArray<Readonly<Record<string, Text>>>;
};

const LISTS = new Set(["item", "category", "wp:comment", "wp:postmeta", "wp:author"]);
/** Finished entries. Everything else, such as revisions and the trash, stays behind. */
const STATUSES = new Set(["publish", "future", "draft", "pending", "private"]);
const INTERNAL_TYPES = new Set(["attachment", "revision", "nav_menu_item", "custom_css", "customize_changeset", "oembed_cache", "wp_block", "wp_global_styles", "wp_navigation", "wp_template", "wp_template_part", "wp_font_family", "wp_font_face"]);

const read = (value: Text) => String(typeof value === "object" ? (value["#text"] ?? "") : (value ?? "")).trim();

/** "2020-05-01 10:00:00" in UTC. Drafts have zeros. */
function readDate(value: Text) {
  const match = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)$/.exec(read(value));
  const date = match && !match[1].startsWith("0000") ? new Date(`${match[1]}T${match[2]}Z`) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

/** Texts from the old editor have empty lines instead of paragraphs. */
function addParagraphs(html: string) {
  if (/<!-- wp:|<p[\s>]/i.test(html)) {
    return html;
  }
  // Code keeps its empty lines.
  return html
    .split(/(<pre[\s\S]*?<\/pre>)/i)
    .map((part, index) =>
      index % 2 === 1
        ? part
        : part
            .split(/\n\s*\n/)
            .map((block) => block.trim())
            .filter(Boolean)
            .map((block) => (/^<(?:h\d|ul|ol|table|blockquote|figure|div|hr|iframe)\b/i.test(block) ? block : `<p>${block.replace(/\n/g, "<br>")}</p>`))
            .join("\n"),
    )
    .join("\n");
}

const escapeHtml = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** The shortcodes that carry content. Others stay as text, and the notes name them. */
function resolveShortcodes(html: string) {
  return html
    .replace(/\[caption[^\]]*\]([\s\S]*?)\[\/caption\]/g, (_, inner: string) => {
      const [, image = inner, caption = ""] = /^(\s*(?:<a[^>]*>)?\s*<img[^>]*>\s*(?:<\/a>)?)([\s\S]*)$/.exec(inner) ?? [];
      return `<figure>${image}<figcaption>${caption.trim()}</figcaption></figure>`;
    })
    .replace(/\[(?:source)?code([^\]]*)\]([\s\S]*?)\[\/(?:source)?code\]/g, (_, attributes: string, code: string) => {
      const language = /(?:lang(?:uage)?)=["']?([\w+#-]+)/.exec(attributes)?.[1];
      const isEscaped = /&(?:lt|gt|amp);/.test(code);
      return `<pre><code${language ? ` class="language-${language}"` : ""}>${isEscaped ? code : escapeHtml(code)}</code></pre>`;
    })
    .replace(/\[embed[^\]]*\]([\s\S]*?)\[\/embed\]/g, (_, url: string) => `<p><a href="${escapeHtml(url.trim())}">${escapeHtml(url.trim())}</a></p>`);
}

/** `[name key="value"]`, `[/name]` and `[gallery]`. A single word in brackets is usually just text. */
const SHORTCODE = /\[\/([a-z][\w-]{2,})\]|\[([a-z][\w-]{2,})\s+[\w-]+=[^\]]*\]|\[(gallery|playlist)\]/g;

const shortcodesIn = (html: string) => [
  ...new Set(
    [...html.replace(/<(pre|code)\b[\s\S]*?<\/\1>/gi, "").matchAll(SHORTCODE)].map(([, closing, open, single]) => closing ?? open ?? single),
  ),
];

function readComments(item: Item): ImportedComment[] {
  return (item["wp:comment"] ?? []).flatMap((comment) => {
    const type = read(comment["wp:comment_type"]);
    const [date, text] = [readDate(comment["wp:comment_date_gmt"]), htmlToText(addParagraphs(read(comment["wp:comment_content"])))];
    const isReal = read(comment["wp:comment_approved"]) === "1" && (type === "" || type === "comment");
    return isReal && date && text
      ? [
          {
            id: read(comment["wp:comment_id"]),
            parentId: read(comment["wp:comment_parent"]).replace(/^0$/, "") || null,
            name: htmlToText(read(comment["wp:comment_author"])) || "Anonymous",
            email: read(comment["wp:comment_author_email"]).toLowerCase(),
            date: date.toISOString(),
            text,
          },
        ]
      : [];
  });
}

/** Reads the file that WordPress writes under Tools, Export. */
export async function readWordPress(source: string): Promise<ImportContent> {
  if (/<!DOCTYPE|<!ENTITY/i.test(source.slice(0, 10_000))) {
    throw new ImportFileError("This is not an export of WordPress.");
  }
  let channel: Readonly<Record<string, Text>> & { readonly item?: readonly Item[]; readonly "wp:author"?: ReadonlyArray<Readonly<Record<string, Text>>> };
  try {
    const parser = new XMLParser({
      ignoreAttributes: false,
      parseTagValue: false,
      parseAttributeValue: false,
      trimValues: false,
      htmlEntities: true,
      isArray: (name) => LISTS.has(name),
    });
    channel = parser.parse(source)?.rss?.channel;
  } catch {
    throw new ImportFileError("The file is damaged. Export it from WordPress again.");
  }
  if (!channel || !("wp:wxr_version" in channel)) {
    throw new ImportFileError("This is not an export of WordPress. In WordPress, choose Tools, Export, All content.");
  }

  const siteUrl = read(channel["wp:base_blog_url"]) || read(channel["wp:base_site_url"]) || read(channel.link) || null;
  const site = siteUrl ? linkKey(siteUrl) : "unknown";
  const locale = toLocale(read(channel.language).slice(0, 2).toLowerCase());
  const authors = new Map((channel["wp:author"] ?? []).map((author) => [read(author["wp:author_login"]), read(author["wp:author_email"]).toLowerCase()]));
  const items = channel.item ?? [];
  const attachments = new Map(
    items.filter((item) => read(item["wp:post_type"]) === "attachment").map((item) => [read(item["wp:post_id"]), read(item["wp:attachment_url"])]),
  );

  const skipped = new Map<string, number>();
  const entries: ImportEntry[] = [];
  const pause = createPause();
  for (const item of items) {
    await pause();
    const [type, status] = [read(item["wp:post_type"]), read(item["wp:status"])];
    if ((type !== "post" && type !== "page") || !STATUSES.has(status)) {
      if (type !== "post" && type !== "page" && !INTERNAL_TYPES.has(type)) {
        skipped.set(type, (skipped.get(type) ?? 0) + 1);
      }
      continue;
    }
    const meta = new Map((item["wp:postmeta"] ?? []).map((entry) => [read(entry["wp:meta_key"]), read(entry["wp:meta_value"])]));
    const html = addParagraphs(resolveShortcodes(read(item["content:encoded"])));
    const { contentMdx, notes, needsLook } = convertText(html, "html");
    const [hosts, shortcodes] = [embeddedHosts(html), shortcodesIn(html)];
    const isProtected = read(item["wp:post_password"]) !== "";
    const yoast = (name: string) => {
      const value = meta.get(`_yoast_wpseo_${name}`) ?? "";
      // Templates such as "%%title%% %%sep%% %%sitename%%" mean nothing here.
      return value.includes("%%") ? null : htmlToText(value) || null;
    };

    entries.push(
      finishEntry({
        kind: type === "post" ? "POST" : "PAGE",
        key: `wordpress:${site}:${read(item["wp:post_id"])}`.slice(0, 191),
        title: htmlToText(read(item.title)),
        slug: read(item["wp:post_name"]) || null,
        summary: htmlToText(read(item["excerpt:encoded"])) || null,
        contentMdx,
        coverUrl: attachments.get(meta.get("_thumbnail_id") ?? "") || null,
        seoTitle: yoast("title"),
        seoDescription: yoast("metadesc"),
        canonicalUrl: yoast("canonical"),
        isPublished: status === "publish" && !isProtected && !needsLook,
        publishedAt: readDate(item["wp:post_date_gmt"]) ?? readDate(item["wp:post_date"]),
        tags: (item.category ?? [])
          .filter((category) => ["category", "post_tag"].includes(category["@_domain"] ?? "") && category["@_nicename"] !== "uncategorized")
          .map((category) => htmlToText(read(category))),
        authorEmail: authors.get(read(item["dc:creator"])) || null,
        comments: readComments(item),
        locale,
        sourceUrl: read(item.link) || null,
        notes: [
          ...notes,
          ...(isProtected ? ["It was protected with a password, so it becomes a draft."] : []),
          ...(status === "private" ? ["It was private, so it becomes a draft."] : []),
          ...(hosts.length > 0 ? [`Embedded content became a link: ${hosts.join(", ")}.`] : []),
          ...(shortcodes.length > 0 ? [`Contains shortcodes of WordPress that mean nothing here: ${shortcodes.join(", ")}.`] : []),
        ],
      }),
    );
  }

  return {
    siteUrl,
    entries: relinkEntries(entries),
    files: [],
    notes: skipped.size > 0 ? [`Left out, because this site has nothing like it: ${[...skipped].map(([type, count]) => `${type} (${count})`).join(", ")}.`] : [],
  };
}
