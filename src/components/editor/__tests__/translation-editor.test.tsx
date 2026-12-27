import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

import { TranslationEditor } from "@/components/editor/TranslationEditor";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const text = { title: "Hello", summary: "", contentMdx: "Text", seoTitle: "", seoDescription: "" };
const original = { ...text, id: "p1", authorId: "w1", locale: "en", hash: "h" } as const;
const saved = { ...text, title: "Dari rekan", contentMdx: "Teks rekan", status: "DRAFT", editorId: "w2", sourceHash: "h", updatedAt: "2026-07-11T12:00:00.000Z" } as const;
const mine = { ...text, title: "Judul saya", contentMdx: "Teks saya", basedOn: "2026-07-11T10:00:00.000Z" };

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("devlogia-translation-p1-id::old", JSON.stringify({ snapshot: mine, autosavedAt: "2026-07-11T10:05:00.000Z", writtenBy: "e1" }));
  render(<TranslationEditor original={original} locale="id" initial={saved} user={{ id: "e1", role: "editor" }} aiEnabled={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Restore changes" }));
});

const question = () => screen.queryByText("This translation was changed after you wrote this");
const save = () => screen.getByRole("button", { name: "Save translation" });

test("a restored text that somebody has overtaken cannot be saved before a decision", () => {
  expect(screen.getByLabelText("Title")).toHaveValue("Judul saya");
  expect(question()).toBeInTheDocument();
  expect(save()).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(screen.getByRole("button", { name: "Go on with my version" }));
  expect(question()).toBeNull();
  expect(save()).not.toHaveAttribute("aria-disabled");
  expect(screen.getByLabelText("Title")).toHaveValue("Judul saya");
});

test("the saved version settles it, also for what is written after that", () => {
  fireEvent.click(screen.getByRole("button", { name: "Use the saved version" }));
  expect(screen.getByLabelText("Title")).toHaveValue("Dari rekan");
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Dari rekan, diperbaiki" } });
  expect(question()).toBeNull();
  expect(save()).not.toHaveAttribute("aria-disabled");
});
