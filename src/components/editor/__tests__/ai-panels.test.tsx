import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useCallback, useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { TranslateWithAi } from "@/components/editor/ai/TranslateWithAi";
import { AiPanels } from "@/components/editor/AiPanels";
import { ContentField } from "@/components/editor/ContentField";
import { useMarkdownField } from "@/components/editor/hooks/useMarkdownField";
import type { EditorPost } from "@/components/editor/types";
import type { AIEvent } from "@/lib/ai/events";

const post: EditorPost = {
  id: "post_1",
  title: "A title",
  slug: "a-title",
  summary: "",
  contentMdx: "It was written by me. The rest is fine and long enough to describe the whole article in a few words, I think.",
  coverUrl: "",
  seoTitle: "",
  seoDescription: "",
  canonicalUrl: "",
  ogImageUrl: "",
  authorId: "writer_1",
  status: "DRAFT",
  locale: "en",
  tags: ["ts"],
  series: "",
  seriesPosition: "",
  publishedAt: null,
  updatedAt: "2026-12-27T10:00:00.000Z",
};
const writer = { id: "writer_1", role: "writer" } as const;
const budget = { used: 1_200, limit: 500_000 };

function Editor({ isEnabled = true, role = "writer" }: { readonly isEnabled?: boolean; readonly role?: "writer" | "viewer" | "admin" }) {
  const [current, setCurrent] = useState(post);
  const change = (fields: Partial<EditorPost>) => setCurrent((old) => ({ ...old, ...fields }));
  const setContent = useCallback((contentMdx: string) => setCurrent((old) => ({ ...old, contentMdx })), []);
  const field = useMarkdownField(current.contentMdx, setContent);
  return (
    <>
      <ContentField value={current.contentMdx} onChange={setContent} field={field} />
      <output data-testid="post">{JSON.stringify(current)}</output>
      <AiPanels isEnabled={isEnabled} hasNews user={{ ...writer, role }} post={current} field={field} onChange={change} />
    </>
  );
}

const shown = () => JSON.parse(screen.getByTestId("post").textContent!) as EditorPost;
const content = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Content" });
const open = (name: string) => userEvent.click(screen.getByText(name, { selector: "summary" }));

function select(text: string) {
  const start = content().value.indexOf(text);
  act(() => {
    content().focus();
    content().setSelectionRange(start, start + text.length);
    // What the handles on a phone cause: no key, no mouse button.
    document.dispatchEvent(new Event("selectionchange"));
  });
}

/** A stream whose events the test sends one by one. */
function controlledStream() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (value) => void (controller = value) });
  const requests: Array<Record<string, unknown>> = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)));
    init.signal?.addEventListener("abort", () => controller.error(new DOMException("Stopped", "AbortError")));
    return new Response(body);
  });
  return {
    requests,
    send: (event: AIEvent) => act(async () => controller.enqueue(new TextEncoder().encode(`${JSON.stringify(event)}\n`))),
    close: () => act(async () => controller.close()),
  };
}

const done = (fields: Partial<Extract<AIEvent, { type: "done" }>> = {}): AIEvent => ({
  type: "done",
  usage: { tokensIn: 1, tokensOut: 1 },
  budget,
  isCutOff: false,
  newLinks: [],
  ...fields,
});

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

test("without a provider there is a sentence instead of buttons, and viewers see nothing", () => {
  const { unmount } = render(<Editor isEnabled={false} />);
  expect(screen.getByText("AI help for writing is not set up on this site.")).toBeInTheDocument();
  expect(screen.queryByText("Write and rewrite")).toBeNull();
  unmount();
  render(<Editor role="viewer" />);
  expect(screen.queryByRole("heading", { name: "AI help" })).toBeNull();
});

test("only people who may research news get that tool", () => {
  const { unmount } = render(<Editor />);
  expect(screen.queryByText("Draft from current news")).toBeNull();
  unmount();
  render(<Editor role="admin" />);
  expect(screen.getByText("Draft from current news")).toBeInTheDocument();
});

describe("rewriting a selection", () => {
  test("shows the text while it is written, and changes nothing until it is accepted", async () => {
    const stream = controlledStream();
    render(<Editor />);
    await open("Write and rewrite");
    expect(screen.getByRole("button", { name: "Make it clearer" })).toBeDisabled();
    select("It was written by me.");
    await userEvent.click(screen.getByRole("button", { name: "Make it clearer" }));
    expect(stream.requests[0]).toMatchObject({ action: "rewrite_clarity", selection: "It was written by me.", postId: "post_1" });

    await stream.send({ type: "text", text: "I wrote" });
    expect(screen.getByText("I wrote")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Replace my text" })).toBeNull();
    await stream.send({ type: "text", text: " it." });
    await stream.send(done({ newLinks: ["https://evil.example/x"], isCutOff: true }));
    await stream.close();

    expect(screen.getByText("https://evil.example/x")).toBeInTheDocument();
    expect(screen.getByText(/ends in the middle/)).toBeInTheDocument();
    expect(screen.getByText(/You have used 1,200 of 500,000 AI tokens/)).toBeInTheDocument();
    expect(shown().contentMdx).toBe(post.contentMdx);

    // The writer goes on writing in front of it. The answer still finds its place.
    await userEvent.type(content(), "New start. ", { initialSelectionStart: 0, initialSelectionEnd: 0 });
    await userEvent.click(screen.getByRole("button", { name: "Replace my text" }));
    expect(shown().contentMdx).toBe(`New start. ${post.contentMdx.replace("It was written by me.", "I wrote it.")}`);
    expect(screen.queryByText("I wrote it.")).toBeNull();
  });

  test("does not overwrite something else when the original is gone", async () => {
    const stream = controlledStream();
    render(<Editor />);
    await open("Write and rewrite");
    select("It was written by me.");
    await userEvent.click(screen.getByRole("button", { name: "Make it shorter" }));
    await stream.send({ type: "text", text: "Mine." });
    await stream.send(done());
    await stream.close();
    await userEvent.clear(content());
    await userEvent.type(content(), "Another text");
    await userEvent.click(screen.getByRole("button", { name: "Replace my text" }));
    expect(shown().contentMdx).toBe("Another text");
    expect(screen.getByText("Mine.")).toBeInTheDocument();
  });

  test("Stop keeps what has arrived", async () => {
    const stream = controlledStream();
    render(<Editor />);
    await open("Write and rewrite");
    await userEvent.click(screen.getByRole("button", { name: "Continue my text" }));
    await stream.send({ type: "text", text: "Half a sentence" });
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    await userEvent.click(await screen.findByRole("button", { name: "Add to the end" }));
    expect(shown().contentMdx).toBe(`${post.contentMdx}\n\nHalf a sentence\n`);
  });

  test("replacing everything is asked first", async () => {
    const stream = controlledStream();
    render(<Editor />);
    await open("Write and rewrite");
    await userEvent.click(screen.getByRole("button", { name: "Write a first draft" }));
    await stream.send({ type: "text", text: "A draft" });
    await stream.send(done());
    await stream.close();
    await userEvent.click(screen.getByRole("button", { name: "Replace everything" }));
    expect(shown().contentMdx).toBe(post.contentMdx);
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Replace everything" }));
    expect(shown().contentMdx).toBe("A draft");
  });

  test("says what went wrong", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ error: "Your AI budget for this month is used up." }, { status: 402 }));
    render(<Editor />);
    await open("Write and rewrite");
    await userEvent.click(screen.getByRole("button", { name: "Write a first draft" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Your AI budget for this month is used up.");
  });
});

test("sentences are accepted or kept one by one", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({
      suggestions: [
        { before: "It was written by me.", after: "I wrote it.", reason: "Say who did it" },
        { before: "The rest is fine", after: "The rest works", reason: "Vague" },
      ],
      budget,
    }),
  );
  render(<Editor />);
  await open("Improve sentences");
  await userEvent.click(screen.getByRole("button", { name: "Look for sentences" }));
  await userEvent.click((await screen.findAllByRole("button", { name: "Use this" }))[0]);
  expect(shown().contentMdx).toBe(post.contentMdx.replace("It was written by me.", "I wrote it."));
  await userEvent.click(screen.getByRole("button", { name: "Keep mine" }));
  expect(shown().contentMdx).toContain("The rest is fine");
  expect(screen.getByText("Nothing left to suggest.")).toBeInTheDocument();
});

test("title, summary and tags are taken over one by one", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({ suggestion: { titles: ["Better title"], summary: "What it is about", slug: "better", tags: ["TS", "testing"] }, budget }),
  );
  render(<Editor />);
  await open("Title, summary and tags");
  await userEvent.click(screen.getByRole("button", { name: "Suggest" }));
  await userEvent.click(await screen.findByRole("button", { name: "Use this summary" }));
  expect(shown()).toMatchObject({ title: "A title", summary: "What it is about", slug: "a-title", tags: ["ts"] });
  expect(screen.getByRole("button", { name: "Use the tag “TS”" })).toHaveAttribute("aria-disabled", "true");
  await userEvent.click(screen.getByRole("button", { name: "Use the tag “testing”" }));
  await userEvent.click(screen.getByRole("button", { name: "Use the title “Better title”" }));
  expect(shown()).toMatchObject({ title: "Better title", tags: ["ts", "testing"] });
});

describe("translating", () => {
  const original = { title: "Hello", summary: "", contentMdx: `${"Part one. ".repeat(500)}\n\n${"Part two. ".repeat(500)}`, seoTitle: "", seoDescription: "" };

  test("goes part by part, continues after a failure, and hands the whole text over", async () => {
    const bodies: Array<{ title?: string; contentMdx?: string }> = [];
    let failures = 1;
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      if (body.contentMdx?.includes("two") && failures-- > 0) {
        return Response.json({ error: "The AI provider did not answer." }, { status: 502 });
      }
      bodies.push(body);
      return Response.json(body.contentMdx ? { contentMdx: body.contentMdx.trim().toUpperCase() } : { title: "Halo" });
    });
    const [onTranslated, onWorking] = [vi.fn(), vi.fn()];
    render(<TranslateWithAi postId="post_1" original={original} locale="id" hasText={false} onWorking={onWorking} onTranslated={onTranslated} />);
    await userEvent.click(screen.getByRole("button", { name: "Translate with AI" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The AI provider did not answer.");
    expect(onTranslated).not.toHaveBeenCalled();
    // The form is locked while it works, so nothing that somebody types is lost.
    expect(onWorking.mock.calls).toEqual([[true], [false]]);

    await userEvent.click(screen.getByRole("button", { name: "Go on with AI" }));
    await waitFor(() => expect(onTranslated).toHaveBeenCalled());
    // The parts that worked were not paid for twice.
    expect(bodies).toHaveLength(3);
    expect(onTranslated).toHaveBeenCalledWith({ title: "Halo", summary: "", seoTitle: "", seoDescription: "", contentMdx: original.contentMdx.toUpperCase() });
  });

  test("asks before it replaces a text in the form", async () => {
    const fetchMock = vi.fn(async () => Response.json({ title: "Halo" }));
    vi.stubGlobal("fetch", fetchMock);
    render(<TranslateWithAi postId="post_1" original={{ ...original, contentMdx: "" }} locale="id" hasText onWorking={vi.fn()} onTranslated={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Translate with AI" }));
    expect(fetchMock).not.toHaveBeenCalled();
    await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Translate with AI" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });
});
