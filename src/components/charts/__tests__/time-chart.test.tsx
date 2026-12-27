import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeAll, expect, test, vi } from "vitest";

import { TimeChart } from "@/components/charts/TimeChart";

const points = [
  { day: "2026-01-01", value: 3 },
  { day: "2026-01-02", value: 0 },
  { day: "2026-01-03", value: 1204 },
];

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});

test("says what it shows, and the keyboard reads single days", () => {
  render(<TimeChart title="Views per day" unit="view" points={points} />);
  const chart = screen.getByRole("img", { name: /Views per day: 1,207 views in 3 days/ });
  expect(screen.queryByRole("status")).not.toBeInTheDocument();

  fireEvent.keyDown(chart, { key: "ArrowLeft" });
  expect(screen.getByRole("status")).toHaveTextContent("1,204 viewsSaturday, January 3, 2026");
  fireEvent.keyDown(chart, { key: "ArrowLeft" });
  expect(screen.getByRole("status")).toHaveTextContent("0 views");
  fireEvent.keyDown(chart, { key: "Home" });
  expect(screen.getByRole("status")).toHaveTextContent("3 views");
  fireEvent.keyDown(chart, { key: "Escape" });
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

test("has every number in a table, the newest first", () => {
  render(<TimeChart title="Views per day" unit="view" points={points} />);
  const rows = within(screen.getByRole("table", { hidden: true })).getAllByRole("row", { hidden: true });
  expect(rows.map((row) => row.textContent)).toEqual(["DayViews", "Saturday, January 3, 20261,204", "Friday, January 2, 20260", "Thursday, January 1, 20263"]);
});

test("a period without visits is a flat line and no error", () => {
  const { container } = render(<TimeChart title="Views" unit="view" points={points.map((point) => ({ ...point, value: 0 }))} />);
  expect(container.innerHTML).not.toContain("NaN");
});
