import { compileMDX } from "next-mdx-remote/rsc";
import rehypeAutolinkHeadings from "rehype-autolink-headings";
import rehypeSlug from "rehype-slug";
import remarkGfm from "remark-gfm";

import type { Cover } from "@/lib/blog/queries";
import { toLocale } from "@/i18n/config";
import { toMdx } from "@/lib/markdown/convert";
import { MAX_RENDER_MS, renderCost } from "@/lib/markdown/cost";
import { rehypeSanitizeMdx } from "@/lib/mdx-sanitize";
import { mdxComponents } from "@/mdx-components";
import { createArticleImage } from "@/mdx-components/ArticleImage";
import { staticComponents } from "@/mdx-components/static";

export type Heading = { readonly id: string; readonly text: string; readonly level: 2 | 3 };

type RenderOptions = {
  /** Images whose size is known. */
  readonly images?: ReadonlyArray<Cover>;
  /** The title shown above the text. Many Markdown files repeat it in their first line. */
  readonly title?: string;
  /** The language of the text. */
  readonly locale?: string;
  /** Plain HTML, for places without the scripts of the page. */
  readonly isStatic?: boolean;
};

type HtmlNode = {
  readonly type: string;
  readonly value?: string;
  tagName?: string;
  readonly properties?: Record<string, unknown>;
  readonly children?: HtmlNode[];
};

const textOf = (node: HtmlNode): string => (node.type === "text" ? (node.value ?? "") : (node.children ?? []).map(textOf).join(""));

/** The page already has its main heading, so a leading copy goes and others move one level down. */
function rehypeDemoteTitles(title: string | undefined) {
  return () => (tree: HtmlNode) => {
    const first = tree.children?.findIndex((node) => node.type === "element") ?? -1;
    const leading = tree.children?.[first];
    if (title && leading?.tagName === "h1" && textOf(leading).trim() === title.trim()) {
      tree.children?.splice(first, 1);
    }
    const visit = (node: HtmlNode) => {
      if (node.tagName === "h1") {
        node.tagName = "h2";
      }
      node.children?.forEach(visit);
    };
    visit(tree);
  };
}

/** Nothing here runs code, so `{name}` is text somebody wrote. Without this it would vanish. */
function remarkShowExpressions() {
  const visit = (node: MarkdownNode) => {
    node.children?.forEach(visit);
    node.children = node.children?.map((child) => {
      const isExpression = child.type === "mdxTextExpression" || child.type === "mdxFlowExpression";
      if (!isExpression || /^\s*(?:\/\*[\s\S]*\*\/\s*)?$/.test(child.value ?? "")) {
        return child;
      }
      const text = { type: "text", value: `{${child.value}}` };
      return child.type === "mdxTextExpression" ? text : { type: "paragraph", children: [text] };
    });
  };
  return visit;
}

/** The boxes of a task list say whether something is done, but not what. */
function rehypeNameTasks() {
  const isBox = (node: HtmlNode) => node.tagName === "input" && node.properties?.type === "checkbox";
  const ownText = (node: HtmlNode): string =>
    node.type === "text" ? (node.value ?? "") : (node.children ?? []).filter(({ tagName }) => tagName !== "ul" && tagName !== "ol").map(ownText).join("");
  const visit = (node: HtmlNode) => {
    if (node.tagName === "li") {
      const box = [node, ...(node.children ?? [])].flatMap(({ children = [] }) => children).find(isBox);
      if (box?.properties) {
        box.properties.ariaLabel = ownText(node).trim();
      }
    }
    node.children?.forEach(visit);
  };
  return visit;
}

const FOOTNOTES = {
  en: {},
  id: { footnoteLabel: "Catatan kaki", footnoteBackLabel: (index: number, again: number) => `Kembali ke rujukan ${index + 1}${again > 1 ? `-${again}` : ""}` },
} as const;

type MarkdownNode = { type: string; value?: string; children?: MarkdownNode[] };

/** Lists the headings with the ids they have on the page. Runs after the ids are assigned. */
function rehypeCollectHeadings(headings: Heading[]) {
  const visit = (node: HtmlNode) => {
    for (const child of node.children ?? []) {
      const level = child.tagName === "h2" ? 2 : child.tagName === "h3" ? 3 : null;
      const text = level ? textOf(child).trim() : "";
      if (level && text && child.properties?.id) {
        headings.push({ id: String(child.properties.id), text, level });
      }
      visit(child);
    }
  };
  return () => visit;
}

async function compile(source: string, { images = [], title, locale, isStatic }: RenderOptions) {
  const headings: Heading[] = [];
  const { content } = await compileMDX({
    source,
    components: { ...mdxComponents, ...(isStatic ? staticComponents : { img: createArticleImage(images) }) },
    options: {
      parseFrontmatter: false,
      mdxOptions: {
        remarkPlugins: [remarkGfm, remarkShowExpressions],
        remarkRehypeOptions: FOOTNOTES[toLocale(locale)],
        rehypePlugins: [
          rehypeSanitizeMdx,
          rehypeDemoteTitles(title),
          rehypeSlug,
          rehypeCollectHeadings(headings),
          rehypeNameTasks,
          // Nobody sees the heading of the footnotes, so a link in it would be a stop at nothing.
          [rehypeAutolinkHeadings, { behavior: "wrap", test: (element: HtmlNode) => element.properties?.id !== "footnote-label" }],
        ],
      },
    },
  });
  return { content, headings };
}

/**
 * Renders the text of a post and lists its headings. A text with something MDX does not understand,
 * such as `<br>` or `{{ name }}`, is repaired first: readers get the article in any case, and authors
 * see the same in the preview.
 */
export async function renderArticle(source: string, options: RenderOptions = {}) {
  if (renderCost(source) > MAX_RENDER_MS) {
    // Saving refuses such texts. This one is from before, or came around it. The bare text costs nothing.
    return { content: <pre className="whitespace-pre-wrap break-words font-sans">{source}</pre>, headings: [] };
  }
  try {
    return await compile(source, options);
  } catch (error) {
    const { contentMdx } = toMdx(source);
    if (contentMdx === source.trim()) {
      throw error;
    }
    return compile(contentMdx, options);
  }
}

export const renderMdx = async (source: string, options?: RenderOptions) => (await renderArticle(source, options)).content;
