import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { assetsOf, forgetOffline, keepOffline, listOffline } from "@/lib/offline";

const ORIGIN = window.location.origin;

/** The part of the Cache API that is used, in memory. */
class FakeCache {
  readonly entries = new Map<string, Response>();
  private readonly keyOf = (request: string | Request) => new URL(typeof request === "string" ? request : request.url, ORIGIN).href;
  match = async (request: string | Request) => this.entries.get(this.keyOf(request))?.clone();
  put = async (request: string, response: Response) => void this.entries.set(this.keyOf(request), response);
  add = async (request: string) => {
    const response = await fetch(request);
    if (!response.ok) throw new TypeError("failed");
    await this.put(request, response);
  };
  delete = async (request: string | Request) => this.entries.delete(this.keyOf(request));
  keys = async () => [...this.entries.keys()].map((url) => new Request(url));
}

let cache: FakeCache | null;
let requested: string[];
const register = vi.fn();
const unregister = vi.fn();
const stored = () => [...(cache?.entries.keys() ?? [])].map((url) => url.replace(ORIGIN, "")).sort();

const PAGE = (name: string) => `
  <link rel="stylesheet" href="/_next/static/css/shared.css">
  <script src="/_next/static/chunks/${name}.js?dpl=1"></script>
  <script>self.__next_f.push([1,"3:I[1,[\\"/_next/static/chunks/lazy-${name}.js\\"]"])</script>
  <img src="/_next/image?url=%2Fuploads%2F${name}.png&amp;w=3840&amp;q=75"
    srcset="/_next/image?url=%2Fuploads%2F${name}.png&amp;w=640&amp;q=75 640w, /_next/image?url=%2Fuploads%2F${name}.png&amp;w=1080&amp;q=75 1080w, /_next/image?url=%2Fuploads%2F${name}.png&amp;w=3840&amp;q=75 3840w">
  <img src="https://elsewhere.example/a.png">`;

beforeEach(() => {
  window.localStorage.clear();
  cache = null;
  requested = [];
  register.mockReset();
  unregister.mockReset();
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("caches", {
    open: async () => (cache ??= new FakeCache()),
    delete: async () => {
      cache = null;
      return true;
    },
  });
  vi.stubGlobal("navigator", { ...navigator, serviceWorker: { register, getRegistration: async () => ({ unregister }) } });
  vi.stubGlobal("fetch", async (path: string) => {
    requested.push(path);
    if (path.includes("missing")) return new Response("", { status: 404 });
    return new Response(path.startsWith("/_next") ? "asset" : PAGE(path.split("/").pop()!));
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const article = (name: string) => ({ postId: name, href: `/blog/${name}`, title: `About ${name}` });

test("finds scripts, styles and one size of every picture of this site", () => {
  expect(assetsOf(PAGE("one"), ORIGIN).sort()).toEqual([
    "/_next/image?url=%2Fuploads%2Fone.png&w=1080&q=75",
    "/_next/static/chunks/lazy-one.js",
    "/_next/static/chunks/one.js",
    "/_next/static/css/shared.css",
  ]);
});

describe("keeping articles", () => {
  test("stores the page with its assets, the list and the offline page, then starts the service worker", async () => {
    await keepOffline(article("one"), "en");
    expect(listOffline()).toMatchObject([{ postId: "one", href: "/blog/one", title: "About one" }]);
    expect(stored()).toEqual(expect.arrayContaining(["/blog/one", "/blog/saved", "/offline", "/_next/static/chunks/one.js", "/_next/static/css/shared.css"]));
    expect(register).toHaveBeenCalledWith("/sw.js");
  });

  test("uses the pages of the language", async () => {
    await keepOffline({ ...article("satu"), href: "/id/blog/satu" }, "id");
    expect(stored()).toEqual(expect.arrayContaining(["/id/blog/satu", "/id/blog/saved", "/id/offline"]));
  });

  test("loads a stored article again only after a day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await keepOffline(article("one"), "en");
    requested = [];
    await keepOffline(article("one"), "en");
    expect(requested).toEqual([]);
    vi.setSystemTime(Date.now() + 25 * 3_600_000);
    await keepOffline(article("one"), "en");
    // Assets have a hash in their name, so the stored ones are still right.
    expect(requested).toEqual(["/blog/one"]);
  });

  test("an article that cannot be loaded is not listed", async () => {
    await expect(keepOffline(article("missing"), "en")).rejects.toThrow("404");
    expect(listOffline()).toEqual([]);
    expect(register).not.toHaveBeenCalled();
    // One failure does not stop the next one.
    await keepOffline(article("one"), "en");
    expect(listOffline()).toHaveLength(1);
  });

  test("does nothing where the browser cannot store pages", async () => {
    vi.stubGlobal("isSecureContext", false);
    await keepOffline(article("one"), "en");
    expect(requested).toEqual([]);
  });
});

describe("forgetting articles", () => {
  test("removes the page and the assets only it used", async () => {
    await keepOffline(article("one"), "en");
    await keepOffline(article("two"), "en");
    await forgetOffline((id) => id === "one");
    expect(listOffline().map(({ postId }) => postId)).toEqual(["two"]);
    expect(stored()).not.toContain("/blog/one");
    expect(stored()).not.toContain("/_next/static/chunks/one.js");
    expect(stored()).toEqual(expect.arrayContaining(["/blog/two", "/_next/static/chunks/two.js", "/_next/static/css/shared.css", "/offline"]));
    expect(unregister).not.toHaveBeenCalled();
  });

  test("the last article takes everything with it", async () => {
    await keepOffline(article("one"), "en");
    await forgetOffline(() => true);
    expect(cache).toBeNull();
    expect(window.localStorage.length).toBe(0);
    expect(unregister).toHaveBeenCalled();
  });
});
