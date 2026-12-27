import { act, render, screen } from "@testing-library/react";
import { toast, Toaster } from "sonner";
import { expect, test, vi } from "vitest";

import { DialogMessages } from "@/components/ui/dialog-messages";

vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));

test("a dialog repeats what is said while it is open, and nothing from before", async () => {
  render(<Toaster />);
  await act(async () => toast.success("Name saved"));
  expect(await screen.findByText("Name saved")).toBeInTheDocument();
  render(
    <div data-testid="dialog">
      <DialogMessages />
    </div>,
  );
  await act(async () => {});
  expect(screen.getByTestId("dialog")).not.toHaveTextContent("Name saved");
  await act(async () => toast.error("That did not work"));
  await vi.waitFor(() => expect(screen.getByTestId("dialog")).toHaveTextContent("That did not work"));
  expect(screen.getByTestId("dialog")).not.toHaveTextContent("Name saved");
});
