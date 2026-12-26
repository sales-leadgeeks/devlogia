import { act, screen } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { LocalTime } from "@/components/ui/local-time";

const originalTimeZone = process.env.TZ;

beforeEach(() => {
  process.env.TZ = "Asia/Jakarta";
});

afterEach(() => {
  if (originalTimeZone === undefined) {
    delete process.env.TZ;
  } else {
    process.env.TZ = originalTimeZone;
  }
  document.body.innerHTML = "";
});

test("hydrates without a mismatch and then shows the viewer's timezone", async () => {
  const element = <LocalTime value="2026-07-11T20:30:00.000Z" />;
  const container = document.createElement("div");
  document.body.append(container);
  container.innerHTML = renderToString(element);
  expect(container.textContent).toBe("Jul 11, 2026, 8:30 PM UTC");

  const onRecoverableError = vi.fn();
  await act(async () => {
    hydrateRoot(container, element, { onRecoverableError });
  });

  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(screen.getByText("Jul 12, 2026, 3:30 AM")).toHaveAttribute("datetime", "2026-07-11T20:30:00.000Z");
});
