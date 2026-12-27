import crypto from "crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { sendWebhook, verifyWebhook, webhookEndpoints } from "@/lib/webhooks";
import { resetRateLimits } from "@/lib/ratelimit";

vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
}));

const { revalidatePath } = await import("next/cache");
const { POST } = await import("@/app/api/webhooks/revalidate/route");
const originalFetch = global.fetch;

describe("webhooks", () => {
  beforeEach(() => {
    resetRateLimits();
    vi.restoreAllMocks();
    vi.mocked(revalidatePath).mockClear();
    global.fetch = originalFetch;
  });

  it("sends a signed event the receiver can verify", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    global.fetch = fetchMock as unknown as typeof fetch;
    process.env.WEBHOOKS_SIGNING_SECRET = "outbound-secret";

    const result = await sendWebhook("https://example.com/one", {
      id: "evt_1",
      type: "post.published",
      payload: { id: "post-1" },
    });

    expect(result).toMatchObject({ ok: true, status: 204, error: null });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit & { headers: Record<string, string>; body: string }];
    expect(url).toBe("https://example.com/one");
    expect(init).toMatchObject({ method: "POST", redirect: "manual", body: JSON.stringify({ id: "post-1" }) });
    expect(init.headers).toMatchObject({ "X-Devlogia-Event": "post.published", "X-Devlogia-Event-Id": "evt_1" });

    const received = {
      body: init.body,
      timestamp: init.headers["X-Devlogia-Timestamp"],
      signature: init.headers["X-Devlogia-Signature"],
    };
    expect(verifyWebhook(received, "outbound-secret")).toBe(true);
    expect(verifyWebhook({ ...received, body: "{}" }, "outbound-secret")).toBe(false);
    expect(verifyWebhook(received, "another-secret")).toBe(false);
    expect(verifyWebhook(received, "outbound-secret", Date.now() + 10 * 60_000)).toBe(false);
  });

  it("reports every kind of failure instead of throwing", async () => {
    process.env.WEBHOOKS_SIGNING_SECRET = "outbound-secret";
    const send = () => sendWebhook("https://example.com/one", { id: "evt_1", type: "post.published", payload: {} });

    global.fetch = vi.fn().mockResolvedValue(new Response(null, { status: 500 })) as unknown as typeof fetch;
    expect(await send()).toMatchObject({ ok: false, status: 500, error: "Endpoint answered 500" });
    global.fetch = vi.fn().mockResolvedValue(new Response(null, { status: 302 })) as unknown as typeof fetch;
    expect(await send()).toMatchObject({ ok: false, status: 302 });
    global.fetch = vi.fn().mockRejectedValue(new DOMException("slow", "TimeoutError")) as unknown as typeof fetch;
    expect(await send()).toMatchObject({ ok: false, status: null, error: "Could not reach the endpoint: no answer within 10 seconds" });
    delete process.env.WEBHOOKS_SIGNING_SECRET;
    expect(await send()).toMatchObject({ ok: false, error: expect.stringContaining("WEBHOOKS_SIGNING_SECRET") });
  });

  it("reads the configured endpoints and skips unusable ones", () => {
    process.env.WEBHOOKS_OUTBOUND_URLS = '["https://example.com/one","https://example.com/two","https://example.com/one"]';
    expect(webhookEndpoints()).toEqual(["https://example.com/one", "https://example.com/two"]);
    process.env.WEBHOOKS_OUTBOUND_URLS = '["ftp://example.com", 7, "https://ok.example.com"]';
    expect(webhookEndpoints()).toEqual(["https://ok.example.com"]);
    for (const broken of ["", "https://example.com", "{}"]) {
      process.env.WEBHOOKS_OUTBOUND_URLS = broken;
      expect(webhookEndpoints()).toEqual([]);
    }
  });

  it("validates inbound webhook signatures", async () => {
    process.env.WEBHOOKS_SIGNING_SECRET = "test-secret";
    const body = JSON.stringify({ slug: "hello-world" });
    const sig = crypto.createHmac("sha256", "test-secret").update(body).digest("hex");

    const request = new Request("http://localhost/api/webhooks/revalidate", {
      method: "POST",
      headers: {
        "x-devlogia-signature": sig,
        "x-forwarded-for": "127.0.0.1",
      },
      body,
    });

    const response = await POST(request);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ revalidated: true });
    expect(revalidatePath).toHaveBeenCalledWith("/en/blog/hello-world");
  });

  it("rejects invalid signatures", async () => {
    process.env.WEBHOOKS_SIGNING_SECRET = "another-secret";
    const body = JSON.stringify({ slug: "hello-world" });
    const request = new Request("http://localhost/api/webhooks/revalidate", {
      method: "POST",
      headers: {
        "x-devlogia-signature": "invalid",
        "x-forwarded-for": "127.0.0.2",
      },
      body,
    });

    const response = await POST(request);
    expect(response.status).toBe(401);
  });

  it("applies rate limiting to inbound webhooks", async () => {
    process.env.WEBHOOKS_SIGNING_SECRET = "rate-secret";
    const body = JSON.stringify({ slug: "limited" });
    const sig = crypto.createHmac("sha256", "rate-secret").update(body).digest("hex");

    const makeRequest = () =>
      new Request("http://localhost/api/webhooks/revalidate", {
        method: "POST",
        headers: {
          "x-devlogia-signature": sig,
          "x-forwarded-for": "10.0.0.1",
        },
        body,
      });

    for (let index = 0; index < 60; index += 1) {
      const response = await POST(makeRequest());
      expect(response.status).toBe(200);
    }

    const limited = await POST(makeRequest());
    expect(limited.status).toBe(429);
  });
});
