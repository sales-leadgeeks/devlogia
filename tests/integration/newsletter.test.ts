import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { DELETE as cancelAllRoute } from "@/app/api/admin/newsletter/announcements/route";
import { DELETE as cancelRoute, POST as announceRoute } from "@/app/api/admin/newsletter/announcements/[postId]/route";
import { GET as exportSubscribers } from "@/app/api/admin/newsletter/export/route";
import { DELETE as deleteSubscriber } from "@/app/api/admin/newsletter/subscribers/[id]/route";
import { GET as listSubscribers } from "@/app/api/admin/newsletter/subscribers/route";
import { POST as confirm } from "@/app/api/subscribe/confirm/route";
import { POST as subscribe } from "@/app/api/subscribe/route";
import { PATCH as changePreferences, POST as unsubscribe } from "@/app/api/unsubscribe/newsletter/route";
import { listRecentAnnouncements } from "@/lib/admin/newsletter";
import { posts } from "@/lib/cms/posts";
import { processBulkEmails, queueBulkEmail, sendAgain } from "@/lib/email";
import { advanceAnnouncements, sendDigests, syncSubscribers } from "@/lib/newsletter/sending";
import { unsubscribe as leaveNewsletter } from "@/lib/newsletter/subscribers";
import { writeSettings } from "@/lib/settings";

import { emailsTo, lastLinkSecret } from "./helpers/email";
import { auditActions, createPost, createUser, prisma, unique, withLock } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn, signOut } from "./helpers/session";

const DAY = 86_400_000;
const newAddress = () => `${unique("reader")}@devlogia.test`;
const find = (email: string) => prisma.subscriber.findUnique({ where: { email } });

const createSubscriber = (data: Partial<Parameters<typeof prisma.subscriber.create>[0]["data"]> = {}) =>
  prisma.subscriber.create({
    data: { email: newAddress(), status: "ACTIVE", confirmedAt: new Date(Date.now() - 30 * DAY), lastDigestAt: new Date(Date.now() - 30 * DAY), ...data } as never,
  });

const livePost = async (data = {}) =>
  createPost(await createUser("writer"), { status: "PUBLISHED", publishedAt: new Date(), title: unique("News"), ...data });

beforeEach(() => vi.stubEnv("EMAIL_PROVIDER", "log"));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("subscribing", () => {
  test("sends nothing but a confirmation until the address is confirmed", async () => {
    const email = newAddress();
    expect((await call(subscribe, { body: { email: email.toUpperCase(), frequency: "WEEKLY", locale: "id" } })).body).toEqual({ ok: true });
    expect(await find(email)).toMatchObject({ status: "PENDING", frequency: "WEEKLY", locale: "id" });
    expect((await emailsTo(email)).map(({ kind }) => kind)).toEqual(["newsletter-confirm"]);

    const token = await lastLinkSecret(email);
    expect((await call(confirm, { body: { token: `${token}x` } })).status).toBe(400);
    expect((await call(confirm, { body: { token } })).status).toBe(200);
    expect(await find(email)).toMatchObject({ status: "ACTIVE", confirmedAt: expect.any(Date), syncedAt: null });
    // A second click on the same link changes nothing.
    expect((await call(confirm, { body: { token } })).status).toBe(200);
  });

  test("answers the same for every address and never bothers people twice", async () => {
    const [known, waiting] = [await createSubscriber({ frequency: "EVERY_POST" }), newAddress()];
    for (const email of [known.email, waiting, waiting]) {
      const { status, body } = await call(subscribe, { body: { email, frequency: "WEEKLY" } });
      expect([status, body]).toEqual([200, { ok: true }]);
    }
    expect(await emailsTo(known.email)).toEqual([]);
    expect(await find(known.email)).toMatchObject({ frequency: "EVERY_POST" });
    expect(await emailsTo(waiting)).toHaveLength(1);
  });

  test("ignores programs that fill in the hidden field", async () => {
    const email = newAddress();
    expect((await call(subscribe, { body: { email, website: "https://spam.example" } })).body).toEqual({ ok: true });
    expect(await find(email)).toBeNull();
  });

  test("somebody who left can come back, but an old link does not bring them back", async () => {
    const email = newAddress();
    await call(subscribe, { body: { email } });
    const old = await lastLinkSecret(email);
    const { id } = (await find(email))!;
    await prisma.subscriber.update({ where: { id }, data: { status: "UNSUBSCRIBED" } });
    expect((await call(confirm, { body: { token: old } })).status).toBe(400);

    await call(subscribe, { body: { email } });
    expect((await call(confirm, { body: { token: await lastLinkSecret(email) } })).status).toBe(200);
  });
});

describe("leaving", () => {
  test("works from the mail program, without a session, and stops what is waiting", async () => {
    const { id, email } = await createSubscriber();
    const { title } = await livePost();
    await prisma.announcement.create({ data: { postId: (await prisma.post.findFirstOrThrow({ where: { title } })).id } });
    await advanceAnnouncements();
    const link = /<([^>]+)>/.exec((await emailsTo(email)).find(({ subject }) => subject === title)!.headers!["List-Unsubscribe"])![1];

    signOut();
    const response = await call(unsubscribe, {
      path: new URL(link).pathname + new URL(link).search,
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    });
    expect(response.status).toBe(200);
    expect(await prisma.subscriber.findUnique({ where: { id } })).toMatchObject({ status: "UNSUBSCRIBED", unsubscribedAt: expect.any(Date) });
    expect(await prisma.emailMessage.count({ where: { recipient: email, status: "PENDING" } })).toBe(0);
  });

  test("the frequency can be changed with the link, and only with it", async () => {
    const { email } = await createSubscriber();
    await prisma.announcement.create({ data: { postId: (await livePost()).id } });
    await advanceAnnouncements();
    const token = await lastLinkSecret(email);
    const change = (value: string) =>
      call(changePreferences, { method: "PATCH", path: `/api/unsubscribe/newsletter?token=${value}`, body: { frequency: "WEEKLY" } });
    expect((await change("made.up")).status).toBe(400);
    expect((await change(token)).status).toBe(200);
    expect(await find(email)).toMatchObject({ frequency: "WEEKLY" });
  });
});

describe("announcing posts", () => {
  test("every subscriber gets a post once, however often and by how many runners the job runs", async () => {
    const people = [await createSubscriber(), await createSubscriber(), await createSubscriber()];
    const weekly = await createSubscriber({ frequency: "WEEKLY" });
    const pending = await createSubscriber({ status: "PENDING", confirmedAt: null });
    const post = await livePost();
    await prisma.announcement.create({ data: { postId: post.id } });

    await Promise.all([advanceAnnouncements(), advanceAnnouncements()]);
    await advanceAnnouncements();

    const received = async (email: string) => (await emailsTo(email)).filter(({ subject }) => subject === post.title).length;
    expect(await Promise.all(people.map(({ email }) => received(email)))).toEqual([1, 1, 1]);
    expect(await received(weekly.email)).toBe(0);
    expect(await received(pending.email)).toBe(0);
    const announcement = await prisma.announcement.findUniqueOrThrow({ where: { postId: post.id } });
    expect(announcement.sentAt).not.toBeNull();
    expect(announcement.recipients).toBeGreaterThanOrEqual(3);

    const late = await createSubscriber({ confirmedAt: new Date() });
    await advanceAnnouncements();
    expect(await received(late.email)).toBe(0);
  });

  test("starts by itself when a new post goes live, but not for old ones or when it is turned off", async () => {
    const admin = await createUser("admin");
    const publish = async (publishedAt?: Date) => {
      const post = await createPost(admin);
      const change = { actor: admin, id: post.id, transition: { action: "publish", override: true, publishAt: publishedAt } } as const;
      await posts.save({ ...change, content: {}, reason: "manual" } as never);
      return prisma.announcement.findUnique({ where: { postId: post.id } });
    };
    expect(await publish()).not.toBeNull();
    expect(await publish(new Date(Date.now() - 10 * DAY))).toBeNull();

    // The scheduler stood still for three days. Somebody planned this post, so it is news.
    const late = await createPost(admin, { status: "SCHEDULED", publishedAt: new Date(Date.now() - 3 * DAY) });
    await posts.publishDue(late.id, new Date());
    expect(await prisma.announcement.findUnique({ where: { postId: late.id } })).not.toBeNull();

    await writeSettings("newsletter", { announcePosts: false }, admin.id);
    expect(await publish()).toBeNull();
    await writeSettings("newsletter", { announcePosts: true }, admin.id);
  });

  test("waits a little, so that somebody can still stop it", async () => {
    vi.stubEnv("NEWSLETTER_DELAY_MINUTES", "");
    const admin = await createUser("admin");
    const post = await createPost(admin, { status: "PUBLISHED", publishedAt: new Date() });
    const { id, createdAt } = await prisma.announcement.create({ data: { postId: post.id } });
    const isSent = async () => (await prisma.announcement.findUniqueOrThrow({ where: { id } })).sentAt !== null;
    await advanceAnnouncements(new Date(createdAt.getTime() + 9 * 60_000));
    expect(await isSent()).toBe(false);
    await advanceAnnouncements(new Date(createdAt.getTime() + 11 * 60_000));
    expect(await isSent()).toBe(true);
    vi.unstubAllEnvs();
  });

  test("an administrator can start and stop it", async () => {
    const admin = await createUser("admin");
    signIn(admin);
    const post = await livePost();
    const [start, stop] = [announceRoute, cancelRoute].map((handler, index) => () =>
      call(handler, { method: index === 0 ? "POST" : "DELETE", params: { postId: post.id } }),
    );
    expect((await start()).status).toBe(200);
    expect((await start()).status).toBe(409);
    expect((await stop()).status).toBe(200);
    const { email } = await createSubscriber();
    await advanceAnnouncements();
    expect((await emailsTo(email)).map(({ subject }) => subject)).not.toContain(post.title);
    expect((await stop()).status).toBe(409);
    expect((await start()).status).toBe(200);
    expect(await auditActions(post.id)).toEqual(["newsletter:announce", "newsletter:cancel", "newsletter:announce"]);

    const draft = await createPost(admin);
    expect((await call(announceRoute, { method: "POST", params: { postId: draft.id } })).status).toBe(404);
    signIn(await createUser("editor"));
    expect((await start()).status).toBe(403);
  });
});

test("everything that waits is listed and can be stopped at once", async () => {
  const admin = await createUser("admin");
  signIn(admin);
  const posts = [];
  for (let index = 0; index < 10; index += 1) {
    const post = await livePost({ publishedAt: new Date(Date.now() - (30 + index) * DAY) });
    await prisma.announcement.create({ data: { postId: post.id } });
    posts.push(post);
  }
  const listed = (await listRecentAnnouncements()).filter(({ state }) => state === "waiting").map(({ id }) => id);
  expect(listed).toEqual(expect.arrayContaining(posts.map(({ id }) => id)));

  signIn(await createUser("editor"));
  expect((await call(cancelAllRoute, { method: "DELETE" })).status).toBe(403);
  signIn(admin);
  const { status, body } = await call(cancelAllRoute, { method: "DELETE" });
  expect(status).toBe(200);
  expect(body.stopped).toBeGreaterThanOrEqual(10);
  expect(await prisma.announcement.count({ where: { postId: { in: posts.map(({ id }) => id) }, canceledAt: null } })).toBe(0);
  expect(await auditActions(posts[0].id)).toEqual(["newsletter:cancel"]);
});

describe("weekly digest", () => {
  test("collects what is new since the last one and comes at most once a week", async () => {
    const post = await livePost();
    const [due, recent, everyPost] = [
      await createSubscriber({ frequency: "WEEKLY", lastDigestAt: new Date(Date.now() - 8 * DAY) }),
      await createSubscriber({ frequency: "WEEKLY", lastDigestAt: new Date(Date.now() - 6 * DAY) }),
      await createSubscriber(),
    ];
    await Promise.all([sendDigests(), sendDigests()]);
    await sendDigests();

    const [digest, ...others] = (await emailsTo(due.email)).filter(({ kind }) => kind === "newsletter-digest");
    expect(others).toEqual([]);
    expect(digest.text).toContain(`/blog/${post.slug}`);
    expect(digest.headers).toHaveProperty("List-Unsubscribe-Post", "List-Unsubscribe=One-Click");
    for (const { email } of [recent, everyPost]) {
      expect((await emailsTo(email)).filter(({ kind }) => kind === "newsletter-digest")).toEqual([]);
    }
  });

  test("leaves out what was stopped, imported or is so new that it can still be stopped", async () => {
    vi.stubEnv("NEWSLETTER_DELAY_MINUTES", "10");
    // Far away from the posts of the other tests.
    const now = Date.now() + 90 * DAY;
    const minutesAgo = (minutes: number) => new Date(now - minutes * 60_000);
    const announced = async (publishedAt: Date, data: object = {}) => {
      const post = await livePost({ publishedAt });
      await prisma.announcement.create({ data: { postId: post.id, createdAt: publishedAt, ...data } });
      return post;
    };
    const fine = await announced(minutesAgo(60));
    const stopped = await announced(minutesAgo(50), { canceledAt: minutesAgo(49) });
    const fresh = await announced(minutesAgo(5));
    const quiet = await livePost({ publishedAt: minutesAgo(40) });
    const quietAndFresh = await livePost({ publishedAt: minutesAgo(4) });
    // The scheduler stood still for a while, so this one is older than the last summary.
    const late = await announced(minutesAgo(30));
    await prisma.post.update({ where: { id: late.id }, data: { publishedAt: new Date(now - 20 * DAY) } });

    const reader = await createSubscriber({ frequency: "WEEKLY", lastDigestAt: new Date(now - 8 * DAY) });
    await sendDigests(new Date(now));
    const digests = async () => (await emailsTo(reader.email)).filter(({ kind }) => kind === "newsletter-digest");
    const [first] = await digests();
    const has = (text: string, { slug }: { slug: string }) => text.includes(`/blog/${slug}\n`);
    expect([fine, quiet, late].map((post) => has(first.text, post))).toEqual([true, true, true]);
    expect([stopped, fresh, quietAndFresh].map((post) => has(first.text, post))).toEqual([false, false, false]);

    // Nothing falls between two summaries, and nothing comes twice.
    await sendDigests(new Date(now + 8 * DAY));
    const second = (await digests()).find(({ text }) => text !== first.text)!;
    expect([fresh, quietAndFresh].map((post) => has(second.text, post))).toEqual([true, true]);
    expect([fine, quiet, late, stopped].some((post) => has(second.text, post))).toBe(false);
  });

  test("has a post once, whether it was sent by hand or taken offline in between", async () => {
    vi.stubEnv("NEWSLETTER_DELAY_MINUTES", "10");
    const admin = await createUser("admin");
    const now = Date.now();
    const reader = await createSubscriber({ frequency: "WEEKLY", lastDigestAt: new Date(now - 8 * DAY) });
    const digestsWith = async ({ slug }: { slug: string }) =>
      (await emailsTo(reader.email)).filter(({ kind, text }) => kind === "newsletter-digest" && text.includes(`/blog/${slug}\n`)).length;

    // Not announced by itself. The weekly summary has it, and then somebody sends it by hand.
    const quiet = await livePost({ publishedAt: new Date(now - 60 * 60_000) });
    // Taken offline before anybody got it.
    const waiting = await livePost({ publishedAt: new Date(now - 60 * 60_000), status: "DRAFT" });
    await prisma.announcement.create({ data: { postId: waiting.id, createdAt: new Date(now - 60 * 60_000) } });
    await sendDigests(new Date(now));
    expect([await digestsWith(quiet), await digestsWith(waiting)]).toEqual([1, 0]);

    signIn(admin);
    expect((await call(announceRoute, { method: "POST", params: { postId: quiet.id } })).status).toBe(200);
    await posts.save({ actor: admin, id: waiting.id, transition: { action: "publish", override: true }, content: {}, reason: "manual" } as never);
    const { createdAt } = await prisma.announcement.findUniqueOrThrow({ where: { postId: waiting.id } });
    expect(createdAt.getTime()).toBeGreaterThanOrEqual(now);

    await prisma.subscriber.update({ where: { id: reader.id }, data: { lastDigestAt: new Date(now) } });
    await sendDigests(new Date(now + 8 * DAY));
    expect(await digestsWith(quiet)).toBe(1);
  });

  test("says how many there are when they do not all fit", async () => {
    const now = Date.now() + 30 * DAY;
    const reader = await createSubscriber({ frequency: "WEEKLY", locale: "id", lastDigestAt: new Date(now - 8 * DAY) });
    for (let index = 0; index < 12; index += 1) {
      await livePost({ publishedAt: new Date(now - index * 60_000) });
    }
    await sendDigests(new Date(now));
    const [digest] = (await emailsTo(reader.email)).filter(({ kind }) => kind === "newsletter-digest");
    expect(digest.text).toContain("12 artikel baru");
    expect(digest.subject).toMatch(/, dan 11 lainnya$/);
    expect(digest.text.match(/\/id\/blog\/\S+/g)).toHaveLength(10);
    expect(digest.text).toMatch(/Lihat semua artikel:\n\S+\/id\/blog\n/);
    await prisma.post.deleteMany({ where: { publishedAt: { gt: new Date(now - 60 * 60_000) } } });
  });
});

/** All files share one queue. A test whose provider fails must not get the emails of the others. */
const alone = (work: () => Promise<void>) => withLock("bulk-emails", work);

describe("delivery", () => {
  test("sends newsletters in batches and keeps going when one address is refused", () => alone(async () => {
    vi.stubEnv("EMAIL_PROVIDER", "resend");
    vi.stubEnv("RESEND_API_KEY", "key");
    vi.stubEnv("EMAIL_FROM", "news@example.com");
    const [good, bad] = [await createSubscriber(), await createSubscriber()];
    const post = await livePost();
    await prisma.announcement.create({ data: { postId: post.id } });
    await advanceAnnouncements();

    type Sent = { to: string[]; headers: Record<string, string> };
    const batches: Sent[][] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      expect(url).toBe("https://api.resend.com/emails/batch");
      expect(new Headers(init.headers).get("idempotency-key")).toMatch(/^[0-9a-f]{64}$/);
      const emails = JSON.parse(String(init.body)) as Sent[];
      batches.push(emails);
      const errors = emails.flatMap(({ to }, index) => (to[0] === bad.email ? [{ index, message: "Invalid address" }] : []));
      return Response.json({ data: [], errors });
    });
    await processBulkEmails();

    const sent = batches.flat();
    expect(sent.filter(({ to }) => to[0] === good.email).length).toBeGreaterThanOrEqual(1);
    expect(sent.every(({ headers }) => headers["List-Unsubscribe"].startsWith("<http"))).toBe(true);
    expect((await emailsTo(good.email)).every(({ status }) => status === "DELIVERED")).toBe(true);
    expect((await emailsTo(bad.email)).every(({ status }) => status === "DEAD")).toBe(true);
  }));

  test("repeats a request exactly when nobody knows whether it arrived", () => alone(async () => {
    vi.stubEnv("EMAIL_PROVIDER", "resend");
    vi.stubEnv("RESEND_API_KEY", "key");
    vi.stubEnv("EMAIL_FROM", "news@example.com");
    const readers = await Promise.all(Array.from({ length: 5 }, () => createSubscriber()));
    const queue = (subject: string) =>
      queueBulkEmail(
        prisma,
        readers.map(({ id, email }) => ({ kind: "test-batch", to: email, subscriberId: id, message: { subject, heading: subject, paragraphs: [], footer: "" }, headers: {} })),
      );
    const seen: Array<{ key: string; body: string }> = [];
    let isLate = true;
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      if (String(init.body).includes(readers[0].email)) {
        seen.push({ key: new Headers(init.headers).get("idempotency-key")!, body: String(init.body) });
      }
      if (isLate) {
        throw new DOMException("No answer in time", "TimeoutError");
      }
      return Response.json({ data: [] });
    });
    const mine = { subscriberId: { in: readers.map(({ id }) => id) } };
    const makeDue = () => prisma.emailMessage.updateMany({ where: { ...mine, status: "PENDING" }, data: { nextAttemptAt: new Date(0) } });
    await queue("First");
    await makeDue();
    await processBulkEmails();
    // These must not slip into the request that is repeated.
    await queue("Second");
    await makeDue();
    await processBulkEmails();
    isLate = false;
    await makeDue();
    await vi.waitFor(async () => {
      await processBulkEmails();
      expect(await prisma.emailMessage.count({ where: { ...mine, status: "PENDING" } })).toBe(0);
    });
    const about = (subject: string) => seen.filter(({ body }) => body.includes(`"${subject}"`));
    expect(about("First").length).toBeGreaterThanOrEqual(2);
    for (const subject of ["First", "Second"]) {
      expect(new Set(about(subject).map(({ key }) => key)).size).toBe(1);
      expect(new Set(about(subject).map(({ body }) => body)).size).toBe(1);
    }
  }));

  test("somebody who leaves does not change a request that may have arrived, only one that did not", () => alone(async () => {
    vi.stubEnv("EMAIL_PROVIDER", "resend");
    vi.stubEnv("RESEND_API_KEY", "key");
    vi.stubEnv("EMAIL_FROM", "news@example.com");
    for (const [name, answer, isSame] of [
      ["unclear", () => Promise.reject(new DOMException("No answer in time", "TimeoutError")), true],
      ["gateway", async () => new Response("", { status: 504 }), true],
      ["refused", async () => Response.json({ message: "Wrong key" }, { status: 403 }), false],
    ] as const) {
      const readers = await Promise.all(Array.from({ length: 3 }, () => createSubscriber()));
      const mine = { subscriberId: { in: readers.map(({ id }) => id) } };
      await queueBulkEmail(
        prisma,
        readers.map(({ id, email }) => ({ kind: "test-leaving", to: email, subscriberId: id, message: { subject: name, heading: name, paragraphs: [], footer: "" }, headers: {} })),
      );
      const seen: Array<{ key: string; to: string[] }> = [];
      let isWorking = false;
      vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
        const to = (JSON.parse(String(init.body)) as Array<{ to: string[] }>).flatMap((email) => email.to);
        if (to.includes(readers[0].email)) {
          seen.push({ key: new Headers(init.headers).get("idempotency-key")!, to });
        }
        return isWorking ? Response.json({ data: [] }) : answer();
      });
      const run = async () => {
        await prisma.emailMessage.updateMany({ where: { ...mine, status: "PENDING" }, data: { nextAttemptAt: new Date(0) } });
        await processBulkEmails();
      };
      await vi.waitFor(async () => {
        await run();
        expect(seen.length).toBeGreaterThan(0);
      });
      await leaveNewsletter(readers[1].id);
      isWorking = true;
      const before = seen.length;
      await vi.waitFor(async () => {
        await run();
        expect(await prisma.emailMessage.count({ where: { ...mine, status: "PENDING" } })).toBe(0);
      });
      const [first, last] = [seen[before - 1], seen.at(-1)!];
      expect([name, last.key === first.key, last.to.includes(readers[1].email)]).toEqual([name, isSame, isSame]);
    }
  }));

  test("goes slower when the provider asks for it, without counting that as a failure", () => alone(async () => {
    vi.stubEnv("EMAIL_PROVIDER", "resend");
    vi.stubEnv("RESEND_API_KEY", "key");
    vi.stubEnv("EMAIL_FROM", "news@example.com");
    const { id, email } = await createSubscriber();
    await queueBulkEmail(prisma, [{ kind: "test-limit", to: email, subscriberId: id, message: { subject: "Slow", heading: "Slow", paragraphs: [], footer: "" }, headers: {} }]);
    let refusals = 0;
    vi.stubGlobal("fetch", async () => {
      refusals += 1;
      return refusals <= 2 ? new Response("{}", { status: 429, headers: { "Retry-After": "0.01" } }) : Response.json({ data: [] });
    });
    await vi.waitFor(async () => {
      await prisma.emailMessage.updateMany({ where: { recipient: email, status: "PENDING" }, data: { nextAttemptAt: new Date(0) } });
      await processBulkEmails();
      expect(await prisma.emailMessage.findFirst({ where: { recipient: email } })).toMatchObject({ status: "DELIVERED", attempts: 1 });
    });
    expect(refusals).toBeGreaterThan(2);
  }));

  test("sends nothing to people who have left, not even what was given up before", () => alone(async () => {
    vi.stubEnv("EMAIL_PROVIDER", "log");
    const [stays, leaves, leavesOtherwise] = await Promise.all([createSubscriber(), createSubscriber(), createSubscriber()]);
    await queueBulkEmail(
      prisma,
      [stays, leaves, leavesOtherwise].map(({ id, email }) => ({ kind: "test-left", to: email, subscriberId: id, message: { subject: "News", heading: "News", paragraphs: [], footer: "" }, headers: {} })),
    );
    const mine = { kind: "test-left" };
    await prisma.emailMessage.updateMany({ where: mine, data: { status: "DEAD" } });
    await leaveNewsletter(leaves.id);
    await prisma.subscriber.update({ where: { id: leavesOtherwise.id }, data: { status: "UNSUBSCRIBED" } });
    expect(await sendAgain(true)).toBeGreaterThanOrEqual(1);
    await processBulkEmails();
    const states = await prisma.emailMessage.findMany({ where: mine, select: { recipient: true, status: true } });
    expect(states).toContainEqual({ recipient: stays.email, status: "DELIVERED" });
    expect(states).toContainEqual({ recipient: leavesOtherwise.email, status: "DEAD" });
    expect(states.some(({ recipient }) => recipient === leaves.email)).toBe(false);
  }));
});

describe("external newsletter service", () => {
  const sync = async (provider: "resend" | "buttondown", answer: (method: string, url: string) => number) => {
    vi.stubEnv("NEWSLETTER_PROVIDER", provider);
    vi.stubEnv("RESEND_API_KEY", "key");
    vi.stubEnv("RESEND_AUDIENCE_ID", "aud");
    vi.stubEnv("BUTTONDOWN_API_KEY", "key");
    const calls: Array<[string, string, unknown]> = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push([init.method!, decodeURIComponent(url), JSON.parse(String(init.body))]);
      return new Response("{}", { status: answer(init.method!, url) });
    });
    // It tells the service about everybody, also about the subscribers of other test files.
    await withLock("subscribers", syncSubscribers);
    return calls;
  };

  test("hears about new and lost subscribers once", async () => {
    await withLock("subscribers", () => prisma.subscriber.updateMany({ data: { syncedAt: new Date() } }));
    const [active, gone, pending] = [
      await createSubscriber(),
      await createSubscriber({ status: "UNSUBSCRIBED" }),
      await createSubscriber({ status: "PENDING" }),
    ];
    const calls = await sync("resend", (method) => (method === "PATCH" ? 404 : 201));
    const about = (email: string) => calls.filter(([, url, body]) => url.includes(email) || JSON.stringify(body).includes(email));
    expect(about(active.email).map(([method, , body]) => [method, body])).toEqual([
      ["PATCH", { unsubscribed: false }],
      ["POST", { email: active.email, unsubscribed: false }],
    ]);
    expect(about(gone.email).map(([method, , body]) => [method, body])).toEqual([["PATCH", { unsubscribed: true }]]);
    expect(about(pending.email)).toEqual([]);
    expect((await find(active.email))?.syncedAt).not.toBeNull();
  });

  test("a refused change is tried again", async () => {
    const { email } = await createSubscriber();
    await sync("buttondown", () => 500);
    expect((await find(email))?.syncedAt).toBeNull();
  });
});

describe("the list in the console", () => {
  test("search, export and delete, for administrators only", async () => {
    const { id, email } = await createSubscriber({ email: `=cmd-${unique("x")}@devlogia.test` });
    signIn(await createUser("admin"));
    const found = await call(listSubscribers, { path: `/api/admin/newsletter/subscribers?q=${encodeURIComponent(email)}` });
    expect(found.body.subscribers).toMatchObject([{ id, email, status: "ACTIVE" }]);

    const file = await call(exportSubscribers);
    expect(file.headers.get("content-disposition")).toContain("subscribers.csv");
    expect(file.body).toContain(`\r\n'${email},ACTIVE,EVERY_POST,en,`);

    expect((await call(deleteSubscriber, { method: "DELETE", params: { id } })).status).toBe(200);
    expect((await call(deleteSubscriber, { method: "DELETE", params: { id } })).status).toBe(404);
    expect(await find(email)).toBeNull();

    signIn(await createUser("editor"));
    for (const request of [call(listSubscribers), call(exportSubscribers), call(deleteSubscriber, { method: "DELETE", params: { id } })]) {
      expect((await request).status).toBe(403);
    }
  });
});
