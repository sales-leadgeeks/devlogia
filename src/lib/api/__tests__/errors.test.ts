import { describe, expect, it } from "vitest";

import { conflict, errorResponse, forbidden, notFound, unauthorized } from "@/lib/api/errors";

describe("api error responses", () => {
  it.each([
    [unauthorized(), 401, { error: "Unauthorized", code: "unauthorized" }],
    [forbidden(), 403, { error: "Forbidden", code: "forbidden" }],
    [notFound(), 404, { error: "Not found", code: "not_found" }],
    [notFound("Workspace not found"), 404, { error: "Workspace not found", code: "not_found" }],
  ])("%s", async (error, status, body) => {
    const response = errorResponse(error);
    expect(response.status).toBe(status);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual(body);
  });

  it("details cannot replace the message or the code", async () => {
    const response = errorResponse(conflict("Changed", { details: { error: "x", code: "y", post: { id: "p" } } }));
    expect(await response.json()).toEqual({ error: "Changed", code: "conflict", post: { id: "p" } });
  });
});
