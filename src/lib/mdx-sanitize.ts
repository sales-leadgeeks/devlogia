import { mdxComponents } from "@/mdx-components";

/**
 * Authors write MDX, which may contain any HTML. Readers, and administrators who open a draft, must
 * not run what a writer puts there. Only the elements and attributes below survive. JavaScript
 * expressions never get this far: next-mdx-remote removes them before anything is compiled.
 */
export const ALLOWED_ELEMENTS: ReadonlySet<string> = new Set([
  "a", "abbr", "article", "aside", "audio", "b", "blockquote", "br", "caption", "cite", "code", "col", "colgroup",
  "dd", "del", "details", "dfn", "div", "dl", "dt", "em", "figcaption", "figure", "footer", "h1", "h2", "h3", "h4",
  "h5", "h6", "header", "hr", "i", "img", "input", "ins", "kbd", "li", "mark", "ol", "p", "picture", "pre", "q", "s",
  "samp", "section", "small", "source", "span", "strong", "sub", "summary", "sup", "table", "tbody", "td", "tfoot",
  "th", "thead", "time", "tr", "track", "u", "ul", "var", "video", "wbr",
]);

/** Their text is code, not content, so it goes as well. Other unknown elements keep their text. */
const REMOVED_WITH_CONTENT = new Set(["script", "style", "template", "noscript", "iframe", "object", "embed", "svg", "math"]);

const URL_ATTRIBUTES = new Set(["href", "src", "srcset", "poster", "cite", "action", "formaction", "data", "xlinkhref"]);

type Attribute = { type: string; name?: string; value?: unknown };
type Node = {
  type: string;
  name?: string | null;
  tagName?: string;
  properties?: Record<string, unknown>;
  attributes?: Attribute[];
  children?: Node[];
};

const isComponent = (name: string) => /^[A-Z]/.test(name) && Object.hasOwn(mdxComponents ?? {}, name);

export function isSafeUrl(value: string) {
  // Browsers ignore control characters and spaces in front of and inside the scheme.
  const compact = [...value].filter((char) => char > " " && char !== "\u007f").join("");
  const scheme = /^([^/?#:]*):/.exec(compact)?.[1];
  return scheme === undefined || /^(https?|mailto|tel)$/i.test(scheme);
}

function isAllowedAttribute(name: string, value: unknown) {
  const normalized = name.toLowerCase().replace(/[^a-z]/g, "");
  if (normalized.startsWith("on") || ["srcdoc", "style", "ref", "dangerouslysetinnerhtml"].includes(normalized)) {
    return false;
  }
  if (!URL_ATTRIBUTES.has(normalized) || typeof value !== "string") {
    return true;
  }
  // "srcset" is a list of URLs.
  return (normalized === "srcset" ? value.split(",") : [value]).every(isSafeUrl);
}

function sanitizeAttributes(node: Node) {
  if (node.properties) {
    node.properties = Object.fromEntries(
      Object.entries(node.properties).filter(([name, value]) => isAllowedAttribute(name, value)),
    );
  }
  if (node.attributes) {
    node.attributes = node.attributes.filter(
      (attribute) =>
        attribute.type === "mdxJsxAttribute" &&
        typeof attribute.name === "string" &&
        (attribute.value === null || typeof attribute.value === "string") &&
        isAllowedAttribute(attribute.name, attribute.value),
    );
  }
}

function sanitizeChildren(parent: Node) {
  parent.children = (parent.children ?? []).flatMap((node) => {
    const isElement = node.type === "element" || node.type.startsWith("mdxJsx");
    if (!isElement) {
      return node.type === "raw" ? [] : [node];
    }
    const name = node.tagName ?? node.name;
    sanitizeChildren(node);
    if (!name) {
      // A fragment: <>text</>
      return node.children ?? [];
    }
    if (REMOVED_WITH_CONTENT.has(name.toLowerCase())) {
      return [];
    }
    if (!ALLOWED_ELEMENTS.has(name) && !isComponent(name)) {
      return node.children ?? [];
    }
    sanitizeAttributes(node);
    return [node];
  });
}

/** The rehype plugin. Put it first: what later plugins add is ours. */
export function rehypeSanitizeMdx() {
  return (tree: Node) => sanitizeChildren(tree);
}
