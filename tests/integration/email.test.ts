import { afterEach, expect, test, vi } from "vitest";

import { GET as runOutbox } from "@/app/api/cron/process-outbox/route";
import { queueEmail } from "@/lib/email";

import { emailsTo } from "./helpers/email";
import { prisma, unique } from "./helpers/fixtures";
import { call } from "./helpers/request";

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

  const response = await call(runOutbox, { headers: { Authorization: "Bearer cron" } });
  expect(response.body.emails).toMatchObject({ retrying: 0, dead: 0 });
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
