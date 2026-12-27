import { expect, test } from "vitest";

import { findOrganization, listOrganizations } from "@/lib/organizations";

import { prisma, unique } from "./helpers/fixtures";

test("there is always an organization, and the oldest one is meant when none is named", async () => {
  const organizations = await listOrganizations();
  expect(organizations.length).toBeGreaterThan(0);
  expect(await findOrganization()).toMatchObject({ id: organizations[0].id });
});

test("another one is found by its ID, and an unknown one is an error", async () => {
  const { id } = await prisma.tenant.create({ data: { name: "Second", slug: unique("second") } });
  expect(await findOrganization(id)).toMatchObject({ id, name: "Second" });
  await expect(findOrganization("missing")).rejects.toMatchObject({ status: 404 });
});
