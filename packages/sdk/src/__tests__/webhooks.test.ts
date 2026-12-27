import { expect, test } from "vitest";

import { signWebhook } from "@/lib/webhooks";

import { verifyWebhookSignature } from "../index";

const SECRET = "a-secret-for-tests";
const now = Date.parse("2026-12-27T12:00:00Z");
const timestamp = String(now / 1000);
const body = '{"id":"post_1","title":"Größe"}';
const signature = signWebhook(body, timestamp, SECRET);

test("accepts what the server signs, and nothing else", async () => {
  expect(await verifyWebhookSignature({ body, timestamp, signature }, SECRET, now)).toBe(true);
  expect(await verifyWebhookSignature({ body: `${body} `, timestamp, signature }, SECRET, now)).toBe(false);
  expect(await verifyWebhookSignature({ body, timestamp, signature }, "another", now)).toBe(false);
  expect(await verifyWebhookSignature({ body, timestamp, signature: `${signature}0` }, SECRET, now)).toBe(false);
  expect(await verifyWebhookSignature({ body, timestamp, signature: null }, SECRET, now)).toBe(false);
});

test("refuses webhooks that were captured earlier", async () => {
  expect(await verifyWebhookSignature({ body, timestamp, signature }, SECRET, now + 299_000)).toBe(true);
  expect(await verifyWebhookSignature({ body, timestamp, signature }, SECRET, now + 301_000)).toBe(false);
  expect(await verifyWebhookSignature({ body, timestamp: "yesterday", signature }, SECRET, now)).toBe(false);
});
