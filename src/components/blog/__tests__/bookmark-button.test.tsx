import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { BookmarkButton } from "@/components/blog/bookmark-button";

const KEY = "devlogia_saved_bookmarks";
let toggle: () => Response;

beforeEach(() => {
  window.localStorage.clear();
  toggle = () => Response.json({ bookmarked: true, guest: true });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "POST" ? toggle() : Response.json({ bookmarks: [] }),
    ),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("a guest can save an article and remove it again", async () => {
  const user = userEvent.setup();
  render(<BookmarkButton postId="post_1" postTitle="A post" slug="a-post" />);

  await user.click(screen.getByRole("button", { name: "Save article" }));
  const remove = await screen.findByRole("button", { name: /^Saved, remove/ });
  await waitFor(() => expect(JSON.parse(window.localStorage.getItem(KEY)!)).toEqual(["post_1"]));

  await waitFor(() => expect(remove).toBeEnabled());
  await user.click(remove);
  await waitFor(() => expect(screen.getByRole("button", { name: "Save article" })).toBeEnabled());
  expect(JSON.parse(window.localStorage.getItem(KEY)!)).toEqual([]);
});

test("restores the previous state when the server rejects the change", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  toggle = () => Response.json({ error: "nope" }, { status: 500 });
  const user = userEvent.setup();
  render(<BookmarkButton postId="post_1" postTitle="A post" slug="a-post" />);

  await user.click(screen.getByRole("button", { name: "Save article" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Save article" })).toBeEnabled());
  expect(JSON.parse(window.localStorage.getItem(KEY) ?? "[]")).toEqual([]);
});

test("an article that is shown as saved is saved, also for people who leave before the answer", async () => {
  let answer = () => {};
  vi.mocked(fetch).mockImplementation(async (_url, init) => {
    if (init?.method !== "POST") return Response.json({ bookmarks: [] });
    expect(init.keepalive).toBe(true);
    await new Promise<void>((resolve) => (answer = resolve));
    return Response.json({ bookmarked: true, guest: true });
  });
  const user = userEvent.setup();
  render(<BookmarkButton postId="post_1" postTitle="A post" slug="a-post" />);

  await user.click(screen.getByRole("button", { name: "Save article" }));
  expect(screen.getByRole("button", { name: /^Saved, remove/ })).toBeVisible();
  expect(JSON.parse(window.localStorage.getItem(KEY) ?? "[]")).toEqual(["post_1"]);
  answer();
});
