import { createHmac, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

const STAND_INS = "http://127.0.0.1:3002";

test("an unexpected error is reported with its request, and without personal data", async ({ request }) => {
  // A payment for a product that does not exist: Stripe has to repeat it, and somebody has to look.
  const session = { id: "cs_1", object: "checkout.session", payment_status: "paid", payment_intent: `pi_${randomUUID()}`, metadata: { tenantId: "x", productId: "jane@example.com" } };
  const data = JSON.stringify({ id: `evt_${randomUUID()}`, object: "event", type: "checkout.session.completed", created: Math.floor(Date.now() / 1000), data: { object: session } });
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", "whsec_e2e").update(`${timestamp}.${data}`).digest("hex");
  const requestId = `e2e-${randomUUID()}`;
  const response = await request.post("/api/webhooks/stripe", { data, headers: { "Content-Type": "application/json", "Stripe-Signature": `t=${timestamp},v1=${signature}`, "x-request-id": requestId } });
  expect(response.status()).toBe(500);
  expect(response.headers()["x-request-id"]).toBe(requestId);
  expect(await response.json()).toEqual({ error: "Something went wrong. Try again.", code: "internal_error" });

  type Report = { readonly tags?: Record<string, string>; readonly exception: { readonly values: ReadonlyArray<{ readonly value: string }> } };
  await expect
    .poll(async () => {
      const reports = (await (await request.get(`${STAND_INS}/sentry-reports`)).json()) as Report[];
      return reports.find(({ tags }) => tags?.requestId === requestId)?.exception.values[0].value;
    })
    .toContain("is for product [email]");
});

test("a monitoring system can read the metrics with its key", async ({ request }) => {
  expect((await request.get("/api/metrics")).status()).toBe(401);
  expect((await request.get("/api/metrics", { headers: { Authorization: "Bearer wrong" } })).status()).toBe(401);
  await request.get("/blog");
  const response = await request.get("/api/metrics?format=prometheus", { headers: { Authorization: "Bearer e2e-metrics" } });
  expect(response.headers()["content-type"]).toContain("text/plain");
  const text = await response.text();
  expect(text).toMatch(/devlogia_http_requests_total\{route="public pages",status="2xx"\} \d+/);
  expect(text).toMatch(/devlogia_queue_waiting\{queue="Emails"\} \d+/);
  expect(text).toMatch(/devlogia_job_failures\{job="cleanup"\} \d+/);
});
