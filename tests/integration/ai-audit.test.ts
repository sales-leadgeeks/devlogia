import { expect, test } from "vitest";

import { recordAuditLog } from "@/lib/ai/guardrails";

import { createUser, prisma } from "./helpers/fixtures";

const raw = async (id: string) => {
  const [row] = await prisma.$queryRaw<Array<{ promptExcerpt: string }>>`SELECT promptExcerpt FROM AIAuditLog WHERE id = ${id}`;
  return row.promptExcerpt;
};
const entry = { task: "writer", promptHash: "0".repeat(64), model: "m", provider: "p" };

test("prompt excerpts are encrypted in the database and readable through the client", async () => {
  const { id: userId } = await createUser("writer");
  const prompt = `Draft about the unreleased product "Nightingale" ${"é".repeat(300)}`;
  await recordAuditLog({ userId, task: "writer", prompt, model: "m", provider: "p", tokens: 1, moderated: false });

  const row = await prisma.aIAuditLog.findFirstOrThrow({ where: { userId } });
  expect(row.promptExcerpt).toBe(prompt.slice(0, 200));
  expect(await raw(row.id)).toMatch(/^v2:/);
  expect(await raw(row.id)).not.toContain("Nightingale");
});

test("every way of writing encrypts, also inside a transaction", async () => {
  const { id: userId } = await createUser("writer");
  const ids = await prisma.$transaction(async (tx) => {
    const created = await tx.aIAuditLog.create({ data: { ...entry, userId, promptExcerpt: "one" } });
    await tx.aIAuditLog.createMany({ data: [{ ...entry, userId, promptExcerpt: "two" }] });
    const changed = await tx.aIAuditLog.create({ data: { ...entry, userId, promptExcerpt: "x" } });
    await tx.aIAuditLog.update({ where: { id: changed.id }, data: { promptExcerpt: "three" } });
    return [created.id, changed.id];
  });
  await prisma.aIAuditLog.updateMany({ where: { id: ids[0] }, data: { promptExcerpt: "four", tokens: 2 } });

  const rows = await prisma.aIAuditLog.findMany({ where: { userId } });
  expect(rows.map((row) => row.promptExcerpt).sort()).toEqual(["four", "three", "two"]);
  for (const row of rows) {
    expect(await raw(row.id)).toMatch(/^v2:/);
  }
});

test("rows from before encryption worked stay readable", async () => {
  const { id } = await prisma.aIAuditLog.create({ data: { ...entry, promptExcerpt: "x" } });
  await prisma.$executeRaw`UPDATE AIAuditLog SET promptExcerpt = 'old: plain' WHERE id = ${id}`;
  expect((await prisma.aIAuditLog.findUniqueOrThrow({ where: { id } })).promptExcerpt).toBe("old: plain");
});
