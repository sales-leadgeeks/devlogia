import { expect, test } from "vitest";

import { axisTicks, labelIndexes } from "@/lib/charts";

test.each([
  [0, [0, 1]],
  [1, [0, 1]],
  [7, [0, 2, 4, 6, 8]],
  [100, [0, 50, 100]],
  [430, [0, 200, 400, 600]],
  [12_345, [0, 5000, 10_000, 15_000]],
])("the axis for %i has round numbers and reaches it", (max, expected) => {
  expect(axisTicks(max)).toEqual(expected);
});

test("labels keep a distance, and the last day always has one", () => {
  expect(labelIndexes(7, 10)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  expect(labelIndexes(30, 6)).toEqual([4, 9, 14, 19, 24, 29]);
  expect(labelIndexes(365, 3)).toEqual([120, 242, 364]);
  expect(labelIndexes(5, 0)).toEqual([4]);
});
