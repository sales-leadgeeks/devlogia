import { describe, expect, it } from "vitest";

import { minutesLabel } from "@/components/blog/post-list";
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

  it("the reading time is a human string", () => {
    expect(minutesLabel(2)).toBe("2 min read");
  });
});
