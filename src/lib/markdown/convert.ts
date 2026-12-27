import { mdxFromMarkdown } from "mdast-util-mdx";
import { micromark } from "micromark";
import { gfm, gfmHtml } from "micromark-extension-gfm";
import { mdxExpression } from "micromark-extension-mdx-expression";
import { mdxJsx } from "micromark-extension-mdx-jsx";
import rehypeParse from "rehype-parse";
import rehypeRemark from "rehype-remark";
import remarkGfm from "remark-gfm";
import remarkMdx from "remark-mdx";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { unified, type Processor } from "unified";

import { mdxComponents } from "@/mdx-components";

type HtmlNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HtmlNode[];
};

/**
 * Videos and other embedded pages do not work in our articles. A link to them does. Comments go:
 * WordPress marks every block with one.
 */
function prepare() {
  const visit = (node: HtmlNode) => {
    if (node.children) {
      node.children = node.children.filter(({ type }) => type !== "comment");
      node.children.forEach(visit);
    }
    const src = node.properties?.src ?? node.properties?.data;
    if (["iframe", "embed", "object"].includes(node.tagName ?? "") && typeof src === "string") {
      const href = src.startsWith("//") ? `https:${src}` : src;
      const host = URL.canParse(href) ? new URL(href).hostname.replace(/^www\./, "") : "an external page";
      Object.assign(node, { tagName: "p", properties: {}, children: [{ type: "element", tagName: "a", properties: { href }, children: [{ type: "text", value: `Open on ${host}` }] }] });
    }
  };
  return visit;
}

const STYLE = { bullet: "-", emphasis: "_", rule: "-", listItemIndent: "one" } as const;

/** `remarkMdx` escapes braces and angle brackets, which would be code in our articles. */
const fromHtml = unified()
  .use(rehypeParse, { fragment: true })
  .use(prepare)
  .use(rehypeRemark)
  .use(remarkGfm)
  .use(remarkMdx)
  .use(remarkStringify, STYLE)
  .freeze();

/** Finds expressions and components without looking at the code in them, so "{{ user.name }}" is no error. */
function looseMdx(this: Processor) {
  const data = this.data() as { micromarkExtensions?: unknown[]; fromMarkdownExtensions?: unknown[] };
  (data.micromarkExtensions ??= []).push(mdxExpression(), mdxJsx());
  (data.fromMarkdownExtensions ??= []).push(mdxFromMarkdown());
}

const looseParser = unified().use(remarkParse).use(remarkGfm).use(looseMdx).freeze();
const htmlParser = unified().use(rehypeParse, { fragment: true }).freeze();
const mdxParser = unified().use(remarkParse).use(remarkGfm).use(remarkMdx).freeze();

export const htmlToMarkdown = (html: string) => String(fromHtml.processSync(html)).trim();

const LINE_ENDS = new Set(["p", "br", "li", "div", "blockquote", "h1", "h2", "h3", "h4", "h5", "h6", "pre", "tr"]);

/** The bare text, with entities resolved and one line per paragraph. Titles and comments are not Markdown here. */
export function htmlToText(html: string) {
  const read = (node: HtmlNode): string => {
    if (node.type === "text") {
      return node.value ?? "";
    }
    const text = (node.children ?? []).map(read).join("");
    const href = node.tagName === "a" ? node.properties?.href : undefined;
    const withLink = typeof href === "string" && /^https?:/.test(href) && !text.includes(href) ? `${text} (${href})` : text;
    return LINE_ENDS.has(node.tagName ?? "") ? `${withLink}\n` : withLink;
  };
  return read(htmlParser.parse(html) as HtmlNode).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

type MdxNode = {
  readonly type: string;
  readonly name?: string | null;
  readonly value?: string;
  readonly children?: readonly MdxNode[];
  readonly position?: { readonly start: { readonly offset?: number }; readonly end: { readonly offset?: number } };
};

/** What the articles of this site can show. Other components would vanish. */
const KNOWN_COMPONENTS = new Set(Object.keys(mdxComponents ?? {}).filter((name) => /^[A-Z]/.test(name)));

/**
 * Articles here never run code, so a `{expression}` would vanish from the text without a trace.
 * These become visible text. Imports of components mean nothing here and go.
 */
function keepExpressions(source: string, tree: MdxNode) {
  const changes: Array<{ start: number; end: number; text: string }> = [];
  const components = new Set<string>();
  const visit = (node: MdxNode) => {
    const [start, end] = [node.position?.start.offset ?? 0, node.position?.end.offset ?? 0];
    if (node.type === "paragraph" && /^(?:import\s+[^;]*?from\s*["']|import\s*["']|export\s+(?:const|let|default|function)\b)/.test(source.slice(start, end))) {
      changes.push({ start, end, text: "" });
      return;
    }
    if (/^mdx(?:Flow|Text)Expression$/.test(node.type) && !/^\s*(?:\/\*[\s\S]*\*\/\s*)?$/.test(node.value ?? "")) {
      changes.push({ start, end, text: source.slice(start, end).replace(/[\\{}<]/g, "\\$&") });
      return;
    }
    if (node.type.startsWith("mdxJsx") && /^[A-Z]/.test(node.name ?? "") && !KNOWN_COMPONENTS.has(node.name!)) {
      components.add(node.name!);
    }
    node.children?.forEach(visit);
  };
  visit(tree);
  const text = changes
    .sort((a, b) => b.start - a.start)
    .reduce((result, change) => result.slice(0, change.start) + change.text + result.slice(change.end), source);
  return { text, components: [...components], isChanged: changes.length > 0 };
}

type Converted = { readonly contentMdx: string; readonly notes: readonly string[] };

const COMPARE = "Contains characters that mean something else here. Compare the result with the original.";

/**
 * Markdown from other systems may contain things that have another meaning in MDX, such as `{` or an
 * element that is never closed. Text that is valid already stays exactly as it is.
 */
export function toMdx(markdown: string): Converted {
  let result: ReturnType<typeof keepExpressions>;
  try {
    result = keepExpressions(markdown, looseParser.parse(markdown));
    mdxParser.parse(result.text);
  } catch {
    const html = micromark(markdown, { allowDangerousHtml: true, extensions: [gfm()], htmlExtensions: [gfmHtml()] });
    return { contentMdx: htmlToMarkdown(html), notes: [COMPARE] };
  }
  const { text, components, isChanged } = result;
  return {
    contentMdx: text.trim(),
    notes: [
      ...(isChanged ? [COMPARE] : []),
      ...(components.length > 0 ? [`Uses components that do not exist here: ${components.join(", ")}. Only the text inside them is shown.`] : []),
    ],
  };
}

/** The host names of embedded pages, for the notes. */
export const embeddedHosts = (html: string) => [
  ...new Set([...html.matchAll(/<(?:iframe|embed)\b[^>]*?\bsrc=["'](?:https?:)?\/\/([^/"']+)/gi)].map(([, host]) => host.replace(/^www\./, ""))),
];
