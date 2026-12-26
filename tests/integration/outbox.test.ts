import { beforeEach, describe, expect, test, vi } from "vitest";

import { MAX_ATTEMPTS, processOutbox, replayDelivery, retryDelayMs } from "@/lib/outbox";
import type { WebhookResult } from "@/lib/webhooks";

import { prisma, unique } from "./helpers/fixtures";

const ok: WebhookResult = { ok: true, status: 200, error: null, durationMs: 5 };
const failure: WebhookResult = { ok: false, status: 500, error: "Endpoint answered 500", durationMs: 5 };

let endpoint: string;

/** This file owns every outbox row in its run: other files only write events. */
beforeEach(async () => {
  await prisma.outboxEvent.deleteMany({});
  endpoint = `https://${unique("hook")}.example.com`;
});

const queue = (type = "post.published") => prisma.outboxEvent.create({ data: { eventType: type, payload: { id: "p1" } } });
const deliveries = (eventId: string) => prisma.webhookDelivery.findMany({ where: { eventId }, orderBy: { url: "asc" } });
const makeDue = () =>
  prisma.webhookDelivery.updateMany({ where: { status: "PENDING" }, data: { nextAttemptAt: new Date(Date.now() - 1000), lockedUntil: null } });

describe("processOutbox", () => {
  test("delivers each event once to every endpoint", async () => {
    const event = await queue();
    const send = vi.fn(async () => ok);
    const endpoints = [endpoint, `${endpoint}/two`];

    expect(await processOutbox({ endpoints, send })).toEqual({ events: 1, delivered: 2, retrying: 0, dead: 0 });
    expect(send).toHaveBeenCalledWith(endpoint, { id: event.id, type: "post.published", payload: { id: "p1" } });
    expect(await deliveries(event.id)).toMatchObject([
      { status: "DELIVERED", attempts: 1, responseCode: 200 },
      { status: "DELIVERED", attempts: 1, responseCode: 200 },
    ]);

    send.mockClear();
    expect(await processOutbox({ endpoints, send })).toMatchObject({ events: 0, delivered: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  test("retries only the endpoint that failed, later", async () => {
    const event = await queue();
    const bad = `${endpoint}/bad`;
    const send = vi.fn(async (url: string) => (url === bad ? failure : ok));
    const before = Date.now();

    expect(await processOutbox({ endpoints: [endpoint, bad], send })).toMatchObject({ delivered: 1, retrying: 1 });
    const failed = (await deliveries(event.id)).find((delivery) => delivery.url === bad)!;
    expect(failed).toMatchObject({ status: "PENDING", attempts: 1, responseCode: 500, lastError: "Endpoint answered 500", lockedUntil: null });
    expect(failed.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(before + 30_000);

    send.mockClear();
    await processOutbox({ endpoints: [], send });
    expect(send).not.toHaveBeenCalled();

    await makeDue();
    send.mockImplementation(async () => ok);
    expect(await processOutbox({ endpoints: [], send })).toMatchObject({ delivered: 1 });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(bad, expect.objectContaining({ id: event.id }));
  });

  test("gives up after the last attempt and can be replayed by hand", async () => {
    const event = await queue();
    const send = vi.fn(async () => failure);
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const summary = await processOutbox({ endpoints: [endpoint], send });
      expect(summary).toMatchObject(attempt === MAX_ATTEMPTS ? { dead: 1 } : { retrying: 1 });
      await makeDue();
    }
    const [dead] = await deliveries(event.id);
    expect(dead).toMatchObject({ status: "DEAD", attempts: MAX_ATTEMPTS });
    await processOutbox({ endpoints: [], send });
    expect(send).toHaveBeenCalledTimes(MAX_ATTEMPTS);

    expect(await replayDelivery(dead.id)).toBe(true);
    send.mockImplementation(async () => ok);
    expect(await processOutbox({ endpoints: [], send })).toMatchObject({ delivered: 1 });
    expect(await replayDelivery("missing")).toBe(false);
  });

  test("several workers never send the same delivery twice", async () => {
    await Promise.all(Array.from({ length: 10 }, () => queue()));
    const send = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return ok;
    });
    const results = await Promise.all(Array.from({ length: 4 }, () => processOutbox({ endpoints: [endpoint], send })));
    // Workers can miss rows another one is still fanning out; the next run picks them up.
    results.push(await processOutbox({ endpoints: [], send }));

    expect(send).toHaveBeenCalledTimes(10);
    expect(results.reduce((sum, result) => sum + result.delivered, 0)).toBe(10);
    expect(results.reduce((sum, result) => sum + result.events, 0)).toBe(10);
  });

  test("takes over a delivery whose worker died, and ignores that worker's late answer", async () => {
    const event = await queue();
    let answer!: (result: WebhookResult) => void;
    const stuck = processOutbox({ endpoints: [endpoint], send: () => new Promise((resolve) => (answer = resolve)) });
    await vi.waitFor(async () => expect((await deliveries(event.id))[0]?.lockedUntil).toBeTruthy());

    expect(await processOutbox({ endpoints: [], send: async () => ok })).toMatchObject({ delivered: 0 });
    await prisma.webhookDelivery.updateMany({ where: { eventId: event.id }, data: { lockedUntil: new Date(Date.now() - 1) } });
    expect(await processOutbox({ endpoints: [], send: async () => ok })).toMatchObject({ delivered: 1 });

    answer(failure);
    await stuck;
    expect(await deliveries(event.id)).toMatchObject([{ status: "DELIVERED", attempts: 2 }]);
  });

  test("an event without endpoints is done", async () => {
    const event = await queue();
    await processOutbox({ endpoints: [], send: async () => ok });
    expect((await prisma.outboxEvent.findUniqueOrThrow({ where: { id: event.id } })).status).toBe("PROCESSED");
    expect(await deliveries(event.id)).toEqual([]);
  });
});

test("backoff doubles and stops growing at six hours", () => {
  expect([1, 2, 3].map((attempt) => retryDelayMs(attempt, 0))).toEqual([30_000, 60_000, 120_000]);
  expect(retryDelayMs(50, 0)).toBe(6 * 3_600_000);
  expect(retryDelayMs(1, 1)).toBe(36_000);
});
