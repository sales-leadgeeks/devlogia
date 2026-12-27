import { expect, test } from "vitest";

import { createUser, prisma, unique } from "./helpers/fixtures";

test("two transactions that wait for each other both succeed", async () => {
  const [a, b] = [await createUser("writer"), await createUser("writer")];
  let runs = 0;
  let arrive = () => {};
  let waiting = 0;
  const both = new Promise<void>((resolve) => (arrive = () => (waiting += 1) === 2 && resolve()));
  // Each of them holds the row that the other one needs next.
  const rename = (first: string, second: string, name: string) =>
    prisma.$transaction(async (tx) => {
      runs += 1;
      await tx.user.update({ where: { id: first }, data: { name } });
      arrive();
      await both;
      await tx.user.update({ where: { id: second }, data: { name } });
      return name;
    });
  const names = [unique("one"), unique("two")];
  expect(await Promise.all([rename(a.id, b.id, names[0]), rename(b.id, a.id, names[1])])).toEqual(names);
  expect(runs).toBe(3);
  const rows = await prisma.user.findMany({ where: { id: { in: [a.id, b.id] } }, select: { name: true } });
  expect(rows[0].name).toBe(rows[1].name);
});

test("other failures are not repeated", async () => {
  let runs = 0;
  await expect(
    prisma.$transaction(async () => {
      runs += 1;
      throw new Error("no");
    }),
  ).rejects.toThrow("no");
  expect(runs).toBe(1);
});
