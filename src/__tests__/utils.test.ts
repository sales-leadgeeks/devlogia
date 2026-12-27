import { describe, expect, it } from "vitest";

import { formatDate, slugify } from "@/lib/utils";

describe("utils", () => {
  it("slugify normalizes strings", () => {
    expect(slugify("Hello World!"))
      .toBe("hello-world");
  });

  it("formatDate formats ISO date", () => {
    const formatted = formatDate("2024-01-01T00:00:00.000Z", "en-US");
    expect(formatted).toMatch(/2024/);
  });
});
