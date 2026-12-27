import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PostEditor } from "@/components/editor/Editor";
import { EMPTY_POST } from "@/components/editor/lib/document";
import type { EditorPost } from "@/components/editor/types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/editor/AiPanels", () => ({ AiPanels: () => null }));

const writer = { id: "w1", role: "writer" } as const;
const editor = { id: "e1", role: "editor" } as const;
const admin = { id: "a1", role: "admin" } as const;

const draft: EditorPost = {
  ...EMPTY_POST,
  id: "p1",
  authorId: "w1",
  title: "Hello world",
  slug: "hello-world",
  summary: "Summary",
  contentMdx: "First line\nSecond line",
  updatedAt: "2026-07-11T10:00:00.000Z",
};

type Sent = { url: string; method: string; body: Record<string, unknown> };
let sent: Sent[];
let stored: EditorPost;
/** Who else has the same post open. */
let others: Array<{ userId: string; name: string; state: string }>;

/** A server that stores what it is sent and moves `updatedAt` on, or answers with `reply`. */
function serve(initial: EditorPost, reply?: (request: Sent) => Response | undefined) {
  stored = initial;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/translations")) {
      return Response.json({ translations: [{ locale: "id", status: null, isOutdated: false }] });
    }
    if (url === "/api/presence") {
      return Response.json({ others });
    }
    const request = { url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : {} };
    sent.push(request);
    const special = reply?.(request);
    if (special) {
      return special;
    }
    const { action, tags, ...fields } = request.body;
    const status = { submit: "IN_REVIEW", approve: "APPROVED", publish: "PUBLISHED", schedule: "SCHEDULED" }[String(action)];
    stored = {
      ...stored,
      ...fields,
      id: stored.id ?? "p1",
      status: (status as EditorPost["status"]) ?? stored.status,
      tags: (tags as string[]) ?? stored.tags,
      updatedAt: new Date(Date.parse(stored.updatedAt ?? "2026-07-11T10:00:00.000Z") + 1000).toISOString(),
    };
    return Response.json({ post: { ...stored, tags: stored.tags.map((name) => ({ tag: { name } })) } });
  });
  vi.stubGlobal("fetch", fetchMock);
}

const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const pause = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  window.localStorage.clear();
  sent = [];
  others = [];
});

describe("saving", () => {
  it("saves drafts by itself and sends the version it started from", async () => {
    serve(draft);
    render(<PostEditor user={writer} aiEnabled={false} initialPost={draft} />);
    type("Title", "Hello again");
    await pause(1600);

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      url: "/api/admin/posts/p1",
      method: "PATCH",
      body: { title: "Hello again", revisionReason: "autosave", expectedUpdatedAt: draft.updatedAt },
    });
    expect(sent[0].body).not.toHaveProperty("publishedAt");
    expect(window.localStorage.getItem("devlogia-editor-p1")).toBeNull();

    type("Title", "Hello once more");
    await pause(1600);
    expect(sent[1].body.expectedUpdatedAt).toBe("2026-07-11T10:00:01.000Z");
    await pause(10_000);
    expect(sent).toHaveLength(2);
  });

  it("never saves a live post by itself, but keeps the changes in the browser", async () => {
    const live = { ...draft, status: "PUBLISHED", publishedAt: "2026-07-01T00:00:00.000Z" } as const;
    serve(live);
    render(<PostEditor user={editor} aiEnabled={false} initialPost={live} />);
    type("Title", "A half-finished thought");
    await pause(5000);
    expect(sent).toEqual([]);
    expect(window.localStorage.getItem("devlogia-editor-p1")).toContain("half-finished");

    fireEvent.click(screen.getByRole("button", { name: "Update post" }));
    await waitFor(() => expect(sent).toHaveLength(1));
    await waitFor(() => expect(window.localStorage.getItem("devlogia-editor-p1")).toBeNull());
  });

  it("keeps what was typed while a save was running", async () => {
    let finish!: () => void;
    serve(draft);
    const answer = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementationOnce(async (...args) => {
      await new Promise<void>((resolve) => (finish = resolve));
      return answer(...args);
    });
    render(<PostEditor user={writer} aiEnabled={false} initialPost={draft} />);
    type("Title", "Hello one");
    await pause(1600);
    type("Title", "Hello two");
    await act(async () => finish());
    expect(field("Title")).toHaveValue("Hello two");
    await pause(1600);
    expect(sent.map(({ body }) => body.title)).toEqual(["Hello one", "Hello two"]);
  });

  it("creates a new post once, then updates it", async () => {
    const replaceState = vi.spyOn(window.history, "replaceState").mockImplementation(() => {});
    serve({ ...EMPTY_POST });
    render(<PostEditor user={writer} aiEnabled={false} />);
    type("Title", "Brand new");
    await pause(1600);
    type("Summary", "With a summary");
    await pause(1600);
    expect(sent.map(({ url, method }) => [method, url])).toEqual([
      ["POST", "/api/admin/posts"],
      ["PATCH", "/api/admin/posts/p1"],
    ]);
    expect(replaceState).toHaveBeenCalledWith(null, "", "/admin/posts/p1");
    replaceState.mockRestore();
  });

  it("tries again after the server was unreachable, but not after a refusal", async () => {
    let status = 503;
    serve(draft, () => (status ? Response.json({ error: "Summary is too long" }, { status }) : undefined));
    render(<PostEditor user={writer} aiEnabled={false} initialPost={draft} />);
    type("Summary", "Something");
    await pause(1600);
    expect(screen.getByText(/Could not reach the server/)).toBeVisible();
    status = 400;
    await pause(15_100);
    expect(sent).toHaveLength(2);
    expect(screen.getByText(/Summary is too long/)).toBeVisible();
    await pause(60_000);
    expect(sent).toHaveLength(2);
  });
});

describe("fields", () => {
  it("lets people type a slug and a comma", async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    serve(draft);
    render(<PostEditor user={writer} aiEnabled={false} initialPost={draft} />);
    await user.clear(field("Slug"));
    await user.type(field("Slug"), "My New Slug");
    expect(field("Slug")).toHaveValue("my-new-slug");
    await user.type(field("Tags"), "nextjs, type script");
    expect(field("Tags")).toHaveValue("nextjs, type script");
  });

  it("the slug follows the title until it is edited or the post is public", () => {
    serve(draft);
    const { unmount } = render(<PostEditor user={writer} aiEnabled={false} />);
    type("Title", "First Idea");
    expect(field("Slug")).toHaveValue("first-idea");
    type("Slug", "own-slug");
    type("Title", "Second Idea");
    expect(field("Slug")).toHaveValue("own-slug");
    unmount();

    const live = { ...draft, status: "PUBLISHED", publishedAt: "2026-07-01T00:00:00.000Z" } as const;
    render(<PostEditor user={editor} aiEnabled={false} initialPost={live} />);
    type("Title", "Renamed");
    expect(field("Slug")).toHaveValue("hello-world");
  });

  it("inserts a block from the slash menu with the keyboard", () => {
    serve(draft);
    render(<PostEditor user={writer} aiEnabled={false} initialPost={{ ...draft, contentMdx: "" }} />);
    const content = field("Content");
    fireEvent.change(content, { target: { value: "/tab" } });
    expect(screen.getByRole("option", { name: "Table" })).toHaveAttribute("aria-selected", "true");
    expect(content).toHaveAttribute("aria-activedescendant", "editor-slash-menu-table");
    fireEvent.keyDown(content, { key: "Enter" });
    expect(content.value).toMatch(/^\| Column/);
    expect(content.value).not.toContain("/tab");
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});

describe("workflow", () => {
  const actions = () =>
    within(screen.getByRole("region", { name: "Editorial status" }))
      .queryAllByRole("button")
      .map((button) => button.textContent);
  const show = (user: typeof writer | typeof editor | typeof admin, status: EditorPost["status"], authorId = "w1") => {
    const { unmount } = render(
      <PostEditor user={user} aiEnabled={false} initialPost={{ ...draft, authorId, status }} />,
    );
    const labels = actions();
    unmount();
    return labels;
  };

  it("offers each role what it may do next", () => {
    expect(show(writer, "DRAFT")).toEqual(["Submit for review"]);
    expect(show(writer, "IN_REVIEW")).toEqual(["Back to draft"]);
    expect(show(writer, "PUBLISHED")).toEqual([]);
    expect(show(editor, "DRAFT")).toEqual(["Submit for review"]);
    expect(show(editor, "IN_REVIEW")).toEqual(["Back to draft", "Request changes", "Approve"]);
    expect(show(editor, "IN_REVIEW", "e1")).not.toContain("Approve");
    expect(show(editor, "APPROVED")).toEqual(["Back to draft", "Request changes", "Schedule", "Publish"]);
    expect(show(admin, "DRAFT")).toEqual(["Submit for review", "Schedule", "Publish"]);
  });

  it("sends pending changes together with the step", async () => {
    serve(draft);
    render(<PostEditor user={writer} aiEnabled={false} initialPost={draft} />);
    type("Title", "Final title");
    fireEvent.click(screen.getByRole("button", { name: "Submit for review" }));
    await waitFor(() => expect(screen.getByTestId("post-status")).toHaveTextContent("In review"));
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toMatchObject({ title: "Final title", action: "submit" });
  });

  it("asks an administrator to accept skipping the review", async () => {
    serve(draft);
    render(<PostEditor user={admin} aiEnabled={false} initialPost={draft} />);
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    const confirm = screen.getByRole("button", { name: "Publish now" });
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /without a review/ }));
    fireEvent.click(confirm);
    await waitFor(() => expect(sent[0]?.body).toMatchObject({ action: "publish", override: true }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Update post" })).toBeVisible());
  });

  it("does not publish without content", () => {
    serve(draft);
    render(<PostEditor user={editor} aiEnabled={false} initialPost={{ ...draft, status: "APPROVED", contentMdx: "" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    expect(screen.getByRole("button", { name: "Publish now" })).toBeDisabled();
  });

  it("warns before a save takes the approval away", () => {
    serve(draft);
    render(<PostEditor user={writer} aiEnabled={false} initialPost={{ ...draft, status: "APPROVED" }} />);
    expect(screen.queryByText(/back to review/)).toBeNull();
    type("Title", "Changed");
    expect(screen.getByText(/sends the post back to review/)).toBeVisible();
  });

  it("is read-only for writers once the post is live, and for viewers", () => {
    render(<PostEditor user={writer} aiEnabled={false} initialPost={{ ...draft, status: "PUBLISHED" }} />);
    expect(field("Title")).toBeDisabled();
    expect(screen.getByText(/Ask an editor to change it/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Update post" })).toBeNull();
  });

  it("shows the reviewer's note", () => {
    const feedback = { text: "Add a source", createdAt: "2026-07-11T10:00:00.000Z" };
    render(<PostEditor user={writer} aiEnabled={false} initialPost={{ ...draft, status: "CHANGES_REQUESTED" }} feedback={feedback} />);
    expect(screen.getByText("Add a source")).toBeVisible();
  });
});

describe("conflicts", () => {
  const theirs = {
    ...draft,
    summary: "Their summary",
    contentMdx: "First line\nTheir second line",
    updatedAt: "2026-07-11T11:00:00.000Z",
  };
  const refuse = (server: EditorPost) => (request: Sent) =>
    request.body.expectedUpdatedAt === server.updatedAt
      ? undefined
      : Response.json({ error: "This post changed since you opened it", post: server }, { status: 409 });

  async function collide() {
    serve(theirs, refuse(theirs));
    render(<PostEditor user={writer} aiEnabled={false} initialPost={draft} />);
    type("Title", "My title");
    type("Content", "My first line\nSecond line");
    await pause(1600);
    expect(screen.getByText("Somebody else changed this post")).toBeVisible();
  }

  it("stops saving until the author decides", async () => {
    await collide();
    type("Title", "My second title");
    await pause(20_000);
    expect(sent).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Save draft" })).toBeDisabled();
  });

  it("keeps my changes and their other changes", async () => {
    await collide();
    fireEvent.click(screen.getByRole("button", { name: "Keep local draft" }));
    await pause(1600);
    expect(sent[1].body).toMatchObject({
      title: "My title",
      summary: "Their summary",
      contentMdx: "My first line\nSecond line",
      expectedUpdatedAt: theirs.updatedAt,
    });
  });

  it("takes their version", async () => {
    await collide();
    fireEvent.click(screen.getByRole("button", { name: "Use their version" }));
    expect(field("Title")).toHaveValue("Hello world");
    expect(field("Content")).toHaveValue(theirs.contentMdx);
    await pause(5000);
    expect(sent).toHaveLength(1);
  });

  it("combines both, field by field", async () => {
    await collide();
    fireEvent.click(screen.getByRole("button", { name: "Compare and combine" }));
    const choice = (name: string, side: string) =>
      within(screen.getByRole("group", { name })).getByRole("radio", { name: side });
    expect(choice("Title", "My version")).toBeChecked();
    expect(choice("Summary", "Their version")).toBeChecked();
    fireEvent.change(screen.getByLabelText("My version of the content"), {
      target: { value: "My first line\nTheir second line" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue with this version" }));
    await pause(1600);
    expect(sent[1].body).toMatchObject({
      title: "My title",
      summary: "Their summary",
      contentMdx: "My first line\nTheir second line",
    });
  });

  it("does not bother anybody when only the status moved on", async () => {
    const reviewed = { ...draft, status: "CHANGES_REQUESTED", updatedAt: "2026-07-11T11:00:00.000Z" } as const;
    serve(reviewed, refuse(reviewed));
    render(<PostEditor user={writer} aiEnabled={false} initialPost={{ ...draft, status: "IN_REVIEW" }} />);
    type("Title", "Better title");
    await pause(1600);
    expect(screen.queryByText("Somebody else changed this post")).toBeNull();
    expect(screen.getByTestId("post-status")).toHaveTextContent("Changes requested");
    await pause(1600);
    expect(sent.at(-1)!.body).toMatchObject({ title: "Better title", expectedUpdatedAt: reviewed.updatedAt });
  });
});

describe("other people", () => {
  it("are named, and those who write stand out", async () => {
    serve(draft);
    others = [{ userId: "u2", name: "Ada", state: "viewing" }];
    render(<PostEditor user={writer} aiEnabled={false} initialPost={draft} />);
    expect(await screen.findByText("Ada has this open, too.")).toBeVisible();
    others = [{ userId: "u2", name: "Ada", state: "editing" }, { userId: "u3", name: "Bob", state: "editing" }];
    await pause(15_100);
    expect(screen.getByText(/are changing this right now/)).toHaveTextContent(/^Ada and Bob are changing/);
    others = [];
    await pause(15_100);
    expect(screen.queryByText(/right now/)).toBeNull();
  });
});
