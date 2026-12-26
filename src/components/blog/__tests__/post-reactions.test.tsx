import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";

import { PostReactions } from "@/components/blog/post-reactions";

const reactions = { clap: 3, heart: 0, fire: 0, rocket: 0, thinking: 0 };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

afterEach(() => vi.unstubAllGlobals());

test("counts a click at once and takes it back when it was not saved", async () => {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === "POST" ? json({ error: "Too many requests" }, 429) : json({ reactions }),
  );
  vi.stubGlobal("fetch", fetchMock);
  render(<PostReactions postId="p1" />);
  const clap = await screen.findByRole("button", { name: "Clap 3" });

  await userEvent.click(clap);
  await waitFor(() => expect(clap).toHaveAccessibleName("Clap 3"));
  expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);

  fetchMock.mockImplementation(async () => json({ reactions: { ...reactions, clap: 4 } }));
  await userEvent.click(clap);
  expect(clap).toHaveAccessibleName("Clap 4");
});

test("stops at ten clicks", async () => {
  const fetchMock = vi.fn(async () => json({ reactions }));
  vi.stubGlobal("fetch", fetchMock);
  render(<PostReactions postId="p1" />);
  const fire = await screen.findByRole("button", { name: "Fire" });
  for (let click = 0; click < 12; click += 1) {
    await userEvent.click(fire);
  }
  expect(fire).toHaveAccessibleName("Fire 10");
  expect(fetchMock).toHaveBeenCalledTimes(11);
});
