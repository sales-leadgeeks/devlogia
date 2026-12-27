import { afterEach, expect, test, vi } from "vitest";

import { POST as sendAgain } from "@/app/api/admin/emails/send-again/route";
import { processBulkEmails, processEmails, queueBulkEmail, queueEmail } from "@/lib/email";

import { emailsTo } from "./helpers/email";
import { auditActions, createUser, prisma, unique } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

// Events of other test files must keep waiting for their own workers.
vi.mock("@/lib/outbox", () => ({ processOutbox: async () => ({ events: 0, delivered: 0, retrying: 0, dead: 0 }) }));

const message = { subject: "Hello", heading: "Hello", paragraphs: ["Text"], footer: "Bye" };
const address = () => `${unique("mail")}@devlogia.test`;

afterEach(() => vi.unstubAllEnvs());

test("an email is stored encrypted, sent by the job and then forgotten", async () => {
  vi.stubEnv("EMAIL_PROVIDER", "log");
  vi.stubEnv("CRON_SECRET", "cron");
  const to = address();
  await queueEmail(prisma, { kind: "test", to, message });
  const [stored] = await prisma.emailMessage.findMany({ where: { recipient: to } });
  expect(stored.content).toMatch(/^v2:/);

  expect(await processEmails(100)).toMatchObject({ retrying: 0, dead: 0 });
  // Workers of other test files may have picked it up first.
  await vi.waitFor(async () => expect(await emailsTo(to)).toMatchObject([{ status: "DELIVERED", subject: "" }]));
  expect(await prisma.emailMessage.findUniqueOrThrow({ where: { id: stored.id } })).toMatchObject({ content: null, attempts: 1 });
});

test("a change that is rolled back sends nothing, and neither does a site without email", async () => {
  vi.stubEnv("EMAIL_PROVIDER", "log");
  const to = address();
  await expect(
    prisma.$transaction(async (tx) => {
      await queueEmail(tx, { kind: "test", to, message });
      throw new Error("rolled back");
    }),
  ).rejects.toThrow("rolled back");
  vi.stubEnv("EMAIL_PROVIDER", "none");
  await queueEmail(prisma, { kind: "test", to, message });
  expect(await emailsTo(to)).toEqual([]);
});

test("one email that cannot be read does not hold up the newsletter", async () => {
  vi.stubEnv("EMAIL_PROVIDER", "log");
  const subscribers = await Promise.all(
    [1, 2, 3].map(() => prisma.subscriber.create({ data: { email: address(), status: "ACTIVE", confirmedAt: new Date() } })),
  );
  await queueBulkEmail(prisma, subscribers.map(({ id, email }) => ({ kind: "newsletter-post", to: email, subscriberId: id, message, headers: {} })));
  const broken = subscribers[1].email;
  await prisma.emailMessage.updateMany({ where: { recipient: broken }, data: { content: "v2:email:made-with-another-key" } });
  await processBulkEmails();
  await vi.waitFor(async () => {
    const states = await prisma.emailMessage.findMany({ where: { recipient: { in: subscribers.map(({ email }) => email) } }, select: { recipient: true, status: true, lastError: true } });
    expect(states.filter(({ recipient }) => recipient !== broken).map(({ status }) => status)).toEqual(["DELIVERED", "DELIVERED"]);
    expect(states.find(({ recipient }) => recipient === broken)).toMatchObject({ status: "DEAD", lastError: expect.stringContaining("cannot be read") });
  });
});

test("what was given up can be sent again, except when it cannot be read or its link has ended", async () => {
  vi.stubEnv("EMAIL_PROVIDER", "log");
  const [to, late] = [address(), address()];
  await queueEmail(prisma, { kind: "contact", to, message });
  await prisma.emailMessage.updateMany({ where: { recipient: to }, data: { status: "DEAD", attempts: 14 } });
  await queueEmail(prisma, { kind: "password-reset", to: late, message });
  await prisma.emailMessage.updateMany({ where: { recipient: late }, data: { createdAt: new Date(Date.now() - 31 * 60_000) } });

  signIn(await createUser("editor"));
  expect((await call(sendAgain, { body: { queue: "emails" } })).status).toBe(403);
  signIn(await createUser("admin"));
  expect((await call(sendAgain, { body: { queue: "everything" } })).status).toBe(400);
  const { status, body } = await call(sendAgain, { body: { queue: "emails" } });
  expect([status, body.count >= 1]).toEqual([200, true]);
  expect(await auditActions("emails")).toContain("email:send_again");
  await processEmails(100);
  await vi.waitFor(async () => {
    expect((await prisma.emailMessage.findFirstOrThrow({ where: { recipient: to } })).status).toBe("DELIVERED");
    expect(await prisma.emailMessage.findFirstOrThrow({ where: { recipient: late } })).toMatchObject({ status: "DEAD", content: null, lastError: expect.stringContaining("had ended") });
  });
});
