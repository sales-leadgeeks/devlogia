import { expect, test } from "vitest";

import { withSocketTimeout } from "@/lib/prisma";

test("queries end when the database hangs, unless the address says something else", () => {
  expect(withSocketTimeout("mysql://user:p%40ss@db:3306/site?connection_limit=5")).toBe("mysql://user:p%40ss@db:3306/site?connection_limit=5&socket_timeout=20");
  expect(withSocketTimeout("mysql://db/site?socket_timeout=90")).toBe("mysql://db/site?socket_timeout=90");
  expect(withSocketTimeout("file:./dev.db")).toBe("file:./dev.db");
});
