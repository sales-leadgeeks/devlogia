import { localePath, type Locale } from "@/i18n/config";

/**
 * Saved articles without a connection. A page is stored with its styles, scripts and pictures when a
 * reader saves it, and `public/sw.js` answers with it when the network does not. Nothing is stored
 * for readers who save nothing.
 */
const CACHE = "devlogia-offline";
const INDEX_KEY = "devlogia-offline-articles";
const MAX_ARTICLES = 50;
const MAX_AGE_MS = 24 * 3_600_000;
/** The widest picture that is worth its space on a phone. */
const MAX_IMAGE_WIDTH = 1_200;

export type OfflineArticle = {
  readonly postId: string;
  /** The address with its language, such as "/id/blog/halo". */
  readonly href: string;
  readonly title: string;
  readonly storedAt: number;
};

export const canStoreOffline = () =>
  typeof window !== "undefined" && window.isSecureContext && "caches" in window && "serviceWorker" in navigator;

const isArticle = (value: unknown): value is OfflineArticle =>
  typeof value === "object" && value !== null && "postId" in value && "href" in value && "title" in value && "storedAt" in value;

function readIndex(): OfflineArticle[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(INDEX_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter(isArticle) : [];
  } catch {
    return [];
  }
}

function writeIndex(articles: readonly OfflineArticle[]) {
  window.localStorage.setItem(INDEX_KEY, JSON.stringify(articles));
}

/** Articles that can be read without a connection, the newest first. */
export const listOffline = () => readIndex().sort((a, b) => b.storedAt - a.storedAt);

/** Everything of this site that a page loads: scripts, styles, fonts, and one size of every picture. */
export function assetsOf(html: string, origin: string): string[] {
  const assets = new Set(Array.from(html.matchAll(/\/_next\/static\/[^"'\\\s<>()]+\.(?:js|css|woff2)/g), ([path]) => path));
  for (const image of new DOMParser().parseFromString(html, "text/html").querySelectorAll("img")) {
    const sizes = (image.getAttribute("srcset") ?? "").split(", ").flatMap((entry) => {
      const [address, width] = entry.trim().split(/\s+/);
      return address && width?.endsWith("w") ? [{ address, width: Number.parseInt(width, 10) }] : [];
    });
    const fitting = sizes.filter(({ width }) => width <= MAX_IMAGE_WIDTH).sort((a, b) => b.width - a.width)[0];
    const url = new URL(fitting?.address ?? image.getAttribute("src") ?? "data:,", origin);
    if (url.origin === origin) {
      assets.add(url.pathname + url.search);
    }
  }
  return [...assets];
}

async function storePage(cache: Cache, href: string) {
  // Without cookies, so that the page is the one everybody sees.
  const response = await fetch(href, { credentials: "omit", headers: { Accept: "text/html" } });
  if (!response.ok || response.redirected) {
    throw new Error(`Could not store ${href}: ${response.status}`);
  }
  const html = await response.clone().text();
  const missing: string[] = [];
  for (const asset of assetsOf(html, window.location.origin)) {
    if (!(await cache.match(asset, { ignoreVary: true }))) {
      missing.push(asset);
    }
  }
  // A picture that fails does not matter: the text is what people want to read.
  await Promise.allSettled(missing.map((asset) => cache.add(asset)));
  await cache.put(href, response);
}

/** Removes assets that no stored page uses any more. */
async function removeUnused(cache: Cache) {
  const keys = await cache.keys();
  const isAsset = ({ url }: Request) => /^\/(_next|uploads)\//.test(new URL(url).pathname);
  const used = new Set<string>();
  for (const key of keys.filter((entry) => !isAsset(entry))) {
    const page = await cache.match(key, { ignoreVary: true });
    for (const asset of assetsOf((await page?.text()) ?? "", window.location.origin)) {
      used.add(asset);
    }
  }
  for (const key of keys.filter(isAsset)) {
    const { pathname, search } = new URL(key.url);
    if (!used.has(pathname + search)) {
      await cache.delete(key);
    }
  }
}

/** One change after the other, so that a list of articles does not load all at once. */
let queue: Promise<unknown> = Promise.resolve();
function inTurn(work: () => Promise<void>): Promise<void> {
  const next = queue.then(work);
  queue = next.catch(() => undefined);
  return next;
}

/** Stores an article, or a new copy when the stored one is older than a day. */
export function keepOffline(article: Omit<OfflineArticle, "storedAt">, locale: Locale): Promise<void> {
  return inTurn(async () => {
    const others = readIndex().filter(({ postId }) => postId !== article.postId);
    const known = readIndex().find(({ postId }) => postId === article.postId);
    const isFresh = known?.href === article.href && Date.now() - known.storedAt < MAX_AGE_MS;
    if (!canStoreOffline() || isFresh || (!known && others.length >= MAX_ARTICLES)) {
      return;
    }
    const cache = await caches.open(CACHE);
    await storePage(cache, article.href);
    if (known && known.href !== article.href) {
      await cache.delete(known.href);
    }
    for (const page of ["/offline", "/blog/saved"].map((path) => localePath(locale, path))) {
      if (!known || !(await cache.match(page, { ignoreVary: true }))) {
        await storePage(cache, page);
      }
    }
    writeIndex([...others, { ...article, storedAt: Date.now() }]);
    await navigator.serviceWorker.register("/sw.js");
  });
}

/** Forgets the articles for which `isGone` is true. The last one takes everything else with it. */
export function forgetOffline(isGone: (postId: string) => boolean): Promise<void> {
  return inTurn(async () => {
    const articles = readIndex();
    const gone = articles.filter(({ postId }) => isGone(postId));
    if (!canStoreOffline() || gone.length === 0) {
      return;
    }
    const rest = articles.filter(({ postId }) => !isGone(postId));
    if (rest.length === 0) {
      window.localStorage.removeItem(INDEX_KEY);
      await caches.delete(CACHE);
      const registration = await navigator.serviceWorker.getRegistration("/");
      await registration?.unregister();
      return;
    }
    const cache = await caches.open(CACHE);
    await Promise.all(gone.map(({ href }) => cache.delete(href)));
    writeIndex(rest);
    await removeUnused(cache);
  });
}
