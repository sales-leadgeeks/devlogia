import { render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import { Dialog } from "@/components/ui/dialog";

test("has a name and a description, and starts in the first field", () => {
  render(
    <Dialog title="Rename" description="Readers see this" onClose={vi.fn()}>
      <input type="hidden" name="id" />
      <input type="file" tabIndex={-1} />
      <input aria-label="Title" />
    </Dialog>,
  );
  expect(screen.getByRole("dialog", { name: "Rename" })).toHaveAccessibleDescription("Readers see this");
  expect(screen.getByRole("textbox", { name: "Title" })).toHaveFocus();
});

test("an alert is announced as one", () => {
  render(<Dialog isAlert title="Delete?" onClose={vi.fn()} />);
  expect(screen.getByRole("alertdialog", { name: "Delete?" })).toBeInTheDocument();
});
