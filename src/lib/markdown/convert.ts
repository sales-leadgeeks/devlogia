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

import { ALLOWED_ELEMENTS } from "@/lib/mdx-sanitize";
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
/** Markdown the way other programs read it. */
const plainParser = unified().use(remarkParse).use(remarkGfm).freeze();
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
  readonly url?: string;
  readonly children?: readonly MdxNode[];
  readonly position?: { readonly start: { readonly offset?: number }; readonly end: { readonly offset?: number } };
};

type Change = { readonly start: number; readonly end: number; readonly text: string };

const applyChanges = (source: string, changes: readonly Change[]) =>
  [...changes]
    .sort((a, b) => b.start - a.start)
    .reduce((result, change) => result.slice(0, change.start) + change.text + result.slice(change.end), source);

/** MDX has no code by indentation. It would become normal text. */
const isIndentedCode = (node: MdxNode, slice: string) => node.type === "code" && !/^[ \t]*(?:```|~~~)/.test(slice);

function toFence(source: string, start: number, code = "") {
  const lineStart = source.slice(source.lastIndexOf("\n", start - 1) + 1, start).replace(/[^>\s]/g, " ");
  return ["```", ...code.split("\n"), "```"].join(`\n${lineStart}`);
}

/** What the articles of this site can show. Other components would vanish. */
const KNOWN_COMPONENTS = new Set(Object.keys(mdxComponents ?? {}).filter((name) => /^[A-Z]/.test(name)));

/**
 * Articles here never run code, so a `{expression}` would vanish from the text without a trace.
 * These become visible text. Imports of components mean nothing here and go.
 */
function keepExpressions(source: string, tree: MdxNode) {
  const changes: Change[] = [];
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
    if (isIndentedCode(node, source.slice(start, end))) {
      changes.push({ start, end, text: toFence(source, start, node.value) });
      return;
    }
    if (node.type.startsWith("mdxJsx") && /^[A-Z]/.test(node.name ?? "") && !KNOWN_COMPONENTS.has(node.name!)) {
      components.add(node.name!);
    }
    node.children?.forEach(visit);
  };
  visit(tree);
  return { text: applyChanges(source, changes), components: [...components], isChanged: changes.length > 0 };
}

const VOID_ELEMENTS = new Set(["area", "br", "col", "embed", "hr", "img", "input", "source", "track", "wbr"]);
/** Old or interactive elements. The page leaves them out and keeps the text in them. */
const IGNORED_ELEMENTS = new Set(["area", "big", "button", "center", "embed", "font", "form", "iframe", "label", "main", "nav", "strike", "tt"]);
/** Their content is no Markdown, so they are converted as a whole. */
const RAW_ELEMENTS = /^<(?:pre|script|style|textarea|iframe|object|embed|svg|math)\b/i;
const HTML_PARTS = /<!--[\s\S]*?(?:-->|$)|<[!?][^>]*>|<\/?[A-Za-z][\w.:-]*(?:"[^"]*"|'[^']*'|[^'">])*>|\\[\s\S]|[<{}]/g;

/** HTML knows `<BR>` and `<img width=20>`, MDX wants `<br />` and `<img width="20" />`. */
function toJsxTag(tag: string) {
  const [, slash, rawName, rest] = /^<(\/?)([\w.:-]+)([\s\S]*)>$/.exec(tag) ?? [];
  const name = KNOWN_COMPONENTS.has(rawName) ? rawName : rawName.toLowerCase();
  if (!KNOWN_COMPONENTS.has(name) && !ALLOWED_ELEMENTS.has(name) && !IGNORED_ELEMENTS.has(name)) {
    // Not an element at all, such as the type in "Array<string>".
    return `\\${tag}`;
  }
  const isVoid = VOID_ELEMENTS.has(name);
  if (slash) {
    return isVoid ? "" : `</${name}>`;
  }
  if (rest.includes("{")) {
    return tag;
  }
  const attributes = [...rest.replace(/\/\s*$/, "").matchAll(/([A-Za-z_][\w:.-]*)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g)].map(([, key, value]) =>
    value === undefined ? key : `${key}=${/^["']/.test(value) ? value : `"${value}"`}`,
  );
  return `<${[name, ...attributes].join(" ")}${isVoid || /\/\s*$/.test(rest) ? " /" : ""}>`;
}

const repairHtml = (html: string) =>
  html.replace(HTML_PARTS, (part) => {
    if (part.startsWith("\\")) {
      return part;
    }
    if (/^<[!?]/.test(part)) {
      return "";
    }
    return part.length === 1 ? `\\${part}` : toJsxTag(part);
  });

const escapeSigns = (text: string) => text.replace(/\\[\s\S]|[<{}]/g, (part) => (part.length === 1 ? `\\${part}` : part));

/** Changes only what MDX reads differently from Markdown. Everything else stays letter for letter. */
function repair(source: string) {
  const changes: Change[] = [];
  const visit = (node: MdxNode) => {
    const [start, end] = [node.position?.start.offset ?? 0, node.position?.end.offset ?? 0];
    const slice = source.slice(start, end);
    const replaceWith = (text: string) => text !== slice && changes.push({ start, end, text });
    if (node.type === "html") {
      replaceWith(RAW_ELEMENTS.test(slice) && !/^<[^>]*>$/.test(slice) ? htmlToMarkdown(slice) : repairHtml(slice));
    } else if (node.type === "text") {
      replaceWith(escapeSigns(slice));
    } else if (node.type === "image" || node.type === "imageReference") {
      const altEnd = Math.max(slice.lastIndexOf("]("), slice.lastIndexOf("]["));
      replaceWith(escapeSigns(slice.slice(0, altEnd)) + slice.slice(altEnd));
    } else if (node.type === "link" && slice.startsWith("<")) {
      const address = slice.slice(1, -1);
      replaceWith(`[${address}](${node.url ?? address})`);
    } else if (isIndentedCode(node, slice)) {
      replaceWith(toFence(source, start, node.value));
    } else {
      node.children?.forEach(visit);
    }
  };
  visit(plainParser.parse(source));
  return applyChanges(source, changes);
}

/** Where MDX gave up, or null when it does not say. */
function findProblem(source: string, error: unknown) {
  const { message = "", place } = error as { message?: string; place?: { start?: { offset?: number }; offset?: number } };
  const [, line, column] = /^Expected a closing tag for .*?\((\d+):(\d+)/.exec(message) ?? [];
  const offset = line
    ? source.split("\n").slice(0, Number(line) - 1).join("\n").length + (line === "1" ? 0 : 1) + Number(column) - 1
    : (place?.start?.offset ?? place?.offset);
  return offset === undefined ? null : source.lastIndexOf("<", offset);
}

const MAX_REPAIR_MS = 300;

/** Elements that are never closed, or closed without having been opened, become visible text. */
function escapeUnbalanced(source: string) {
  const started = performance.now();
  let text = source;
  while (performance.now() - started < MAX_REPAIR_MS) {
    try {
      mdxParser.parse(text);
      return text;
    } catch (error) {
      const position = findProblem(text, error);
      if (position === null || position < 0 || text[position - 1] === "\\") {
        return null;
      }
      text = `${text.slice(0, position)}\\${text.slice(position)}`;
    }
  }
  return null;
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
    const repaired = escapeUnbalanced(repair(markdown));
    if (repaired !== null) {
      return { contentMdx: repaired.trim(), notes: [COMPARE] };
    }
    // Reading many elements that were never closed takes minutes.
    if ((markdown.match(/<[a-z]/gi)?.length ?? 0) > 300) {
      return { contentMdx: escapeSigns(markdown).trim(), notes: [COMPARE] };
    }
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
