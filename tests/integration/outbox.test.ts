import { beforeEach, describe, expect, test, vi, type Mock } from "vitest";

import { POST as replayRoute } from "@/app/api/admin/webhooks/deliveries/[id]/replay/route";
import { GET as listDeliveriesRoute } from "@/app/api/admin/webhooks/deliveries/route";
import { MAX_ATTEMPTS, retryDelayMs } from "@/lib/delivery-queue";
import { processOutbox, replayDelivery } from "@/lib/outbox";
import type { sendWebhook, WebhookResult } from "@/lib/webhooks";

import { auditActions, createUser, prisma, unique } from "./helpers/fixtures";
import { runDeferredWork } from "./helpers/next";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

const ok: WebhookResult = { ok: true, status: 200, error: null, durationMs: 5 };
const failure: WebhookResult = { ok: false, status: 500, error: "Endpoint answered 500", durationMs: 5 };

let endpoint: string;

/**
 * Other files queue events in the same database at the same time, and these workers pick them up
 * too. So the tests look at their own events, never at totals.
 */
beforeEach(() => {
  endpoint = `https://${unique("hook")}.example.com`;
});

/** Older than everything else, because a run takes the oldest fifty and other files may queue more. */
const queue = (type = "post.published") => prisma.outboxEvent.create({ data: { eventType: type, payload: { id: "p1" }, createdAt: new Date(0) } });
const deliveries = (eventId: string) => prisma.webhookDelivery.findMany({ where: { eventId }, orderBy: { url: "asc" } });
const makeDue = (eventId: string) =>
  prisma.webhookDelivery.updateMany({
    where: { eventId, status: "PENDING" },
    data: { nextAttemptAt: new Date(Date.now() - 1000), lockedUntil: null },
  });
/** The endpoints an event was sent to. */
const sentTo = (send: Mock<typeof sendWebhook>, eventId: string) =>
  send.mock.calls.filter(([, event]) => event.id === eventId).map(([url]) => url);

describe("processOutbox", () => {
  test("delivers each event once to every endpoint", async () => {
    const event = await queue();
    const send = vi.fn<typeof sendWebhook>(async () => ok);
    const endpoints = [endpoint, `${endpoint}/two`];

    await processOutbox({ endpoints, send });
    expect(sentTo(send, event.id).sort()).toEqual(endpoints);
    expect(send).toHaveBeenCalledWith(endpoint, { id: event.id, type: "post.published", payload: { id: "p1" } });
    expect(await deliveries(event.id)).toMatchObject([
      { status: "DELIVERED", attempts: 1, responseCode: 200 },
      { status: "DELIVERED", attempts: 1, responseCode: 200 },
    ]);

    await processOutbox({ endpoints, send });
    expect(sentTo(send, event.id)).toHaveLength(2);
  });

  test("retries only the endpoint that failed, later", async () => {
    const event = await queue();
    const bad = `${endpoint}/bad`;
    const send = vi.fn<typeof sendWebhook>(async (url) => (url === bad ? failure : ok));
    const before = Date.now();

    await processOutbox({ endpoints: [endpoint, bad], send });
    const failed = (await deliveries(event.id)).find((delivery) => delivery.url === bad)!;
    expect(failed).toMatchObject({ status: "PENDING", attempts: 1, responseCode: 500, lastError: "Endpoint answered 500", lockedUntil: null });
    expect(failed.nextAttemptAt.getTime()).toBeGreaterThanOrEqual(before + 30_000);

    send.mockClear();
    await processOutbox({ endpoints: [], send });
    expect(sentTo(send, event.id)).toEqual([]);

    await makeDue(event.id);
    send.mockImplementation(async () => ok);
    await processOutbox({ endpoints: [], send });
    expect(sentTo(send, event.id)).toEqual([bad]);
    expect((await deliveries(event.id)).map(({ status }) => status)).toEqual(["DELIVERED", "DELIVERED"]);
  });

  test("gives up after the last attempt and can be replayed by hand", async () => {
    const event = await queue();
    const send = vi.fn<typeof sendWebhook>(async () => failure);
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      await processOutbox({ endpoints: [endpoint], send });
      const status = attempt === MAX_ATTEMPTS ? "DEAD" : "PENDING";
      expect(await deliveries(event.id)).toMatchObject([{ status, attempts: attempt }]);
      await makeDue(event.id);
    }
    const [dead] = await deliveries(event.id);
    await processOutbox({ endpoints: [], send });
    expect(sentTo(send, event.id)).toHaveLength(MAX_ATTEMPTS);

    expect(await replayDelivery(dead.id)).toBe(true);
    send.mockImplementation(async () => ok);
    await processOutbox({ endpoints: [], send });
    expect(await deliveries(event.id)).toMatchObject([{ status: "DELIVERED", attempts: 1 }]);
    expect(await replayDelivery("missing")).toBe(false);
  });

  test("several workers never send the same delivery twice", async () => {
    const events = await Promise.all(Array.from({ length: 10 }, () => queue()));
    const send = vi.fn<typeof sendWebhook>(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return ok;
    });
    await Promise.all(Array.from({ length: 4 }, () => processOutbox({ endpoints: [endpoint], send })));
    // Workers can miss rows another one is still fanning out; the next run picks them up.
    await processOutbox({ endpoints: [], send });

    for (const event of events) {
      expect(sentTo(send, event.id)).toEqual([endpoint]);
      expect(await deliveries(event.id)).toMatchObject([{ status: "DELIVERED", attempts: 1 }]);
    }
  });

  test("takes over a delivery whose worker died, and ignores that worker's late answer", async () => {
    const event = await queue();
    let answer!: (result: WebhookResult) => void;
    const stuck = processOutbox({
      endpoints: [endpoint],
      send: async (_url, { id }) => (id === event.id ? new Promise((resolve) => (answer = resolve)) : ok),
    });
    await vi.waitFor(async () => expect((await deliveries(event.id))[0]?.lockedUntil).toBeTruthy());

    await processOutbox({ endpoints: [], send: async () => ok });
    expect(await deliveries(event.id)).toMatchObject([{ status: "PENDING", attempts: 1 }]);
    await prisma.webhookDelivery.updateMany({ where: { eventId: event.id }, data: { lockedUntil: new Date(Date.now() - 1) } });
    await processOutbox({ endpoints: [], send: async () => ok });
    expect(await deliveries(event.id)).toMatchObject([{ status: "DELIVERED", attempts: 2 }]);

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

describe("the delivery history", () => {
  const list = (query = "") => call(listDeliveriesRoute, { path: `/api/admin/webhooks/deliveries${query}` });
  const replay = (id: string) => call(replayRoute, { params: { id } });

  test("lists deliveries page by page without showing secrets in URLs", async () => {
    const send = async (url: string) => (url.includes("bad") ? failure : ok);
    const events: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      events.push((await queue()).id);
      await processOutbox({ endpoints: [`${endpoint}/services/bad?token=super-secret-1234`], send });
    }
    signIn(await createUser("admin"));

    // Rows of other tests can sit in between, so this walks every page and keeps its own.
    const host = new URL(endpoint).host;
    const mine: Array<{ eventId: string; endpoint: string }> = [];
    let cursor: string | null = null;
    do {
      const { body } = await list(`?limit=2&status=PENDING${cursor ? `&cursor=${cursor}` : ""}`);
      expect(body.deliveries.length).toBeLessThanOrEqual(2);
      expect(JSON.stringify(body)).not.toContain("super-secret");
      mine.push(...body.deliveries.filter(({ eventId }: { eventId: string }) => events.includes(eventId)));
      cursor = body.nextCursor;
    } while (cursor);

    // Each exactly once, newest first.
    expect(mine.map(({ eventId }) => eventId)).toEqual(events.toReversed());
    expect(mine[0]).toMatchObject({
      event: "post.published",
      status: "PENDING",
      attempts: 1,
      responseCode: 500,
      endpoint: `${host}/…1234`,
    });
  });

  test("replays a delivery after the response and records who did it", async () => {
    vi.stubEnv("WEBHOOKS_SIGNING_SECRET", "secret");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }));
    const event = await queue();
    await processOutbox({ endpoints: [endpoint], send: async () => ok });
    const [delivery] = await deliveries(event.id);
    const calls = () => fetchMock.mock.calls.filter(([url]) => url === endpoint);

    signIn(await createUser("editor"));
    expect((await replay(delivery.id)).status).toBe(403);
    signIn(await createUser("admin"));
    expect((await replay("missing")).status).toBe(404);
    expect((await replay(delivery.id)).status).toBe(200);
    await runDeferredWork();

    expect(calls()).toHaveLength(1);
    expect(await deliveries(event.id)).toMatchObject([{ status: "DELIVERED", attempts: 1 }]);
    expect(await auditActions(delivery.id)).toEqual(["webhook:replay"]);
    vi.unstubAllEnvs();
    fetchMock.mockRestore();
  });
});
