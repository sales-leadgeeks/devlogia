import path from "node:path";
import { rm } from "node:fs/promises";

import { PrismaClient, RoleName } from "@prisma/client";
import type { TestProject } from "vitest/node";

import { createFreshDatabase } from "../../scripts/database/db-fresh.mjs";
import { loadEnvFileInto } from "../../scripts/database/local-db.mjs";

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

const repoRoot = path.resolve(__dirname, "../..");

/**
 * Creates a new migrated database for this run and drops exactly that database afterwards. The one
 * named in DATABASE_URL is never touched.
 */
export default async function setup(project: TestProject) {
  loadEnvFileInto(path.join(repoRoot, ".env"), process.env);
  loadEnvFileInto(path.join(repoRoot, ".env.test"), process.env);

  const created = await createFreshDatabase({ quiet: true, seed: false }).catch((error: unknown) => {
    throw new Error(
      "The integration tests need a local database. Start MySQL with `pnpm db:up`, or run only the unit tests with `pnpm test:unit`.",
      { cause: error },
    );
  });

  const prisma = new PrismaClient({ datasources: { db: { url: created.url } } });
  await prisma.role.createMany({ data: Object.values(RoleName).map((name) => ({ name, description: name })) });
  await prisma.$disconnect();
  project.provide("databaseUrl", created.url);

  return async () => {
    if (created.filePath) {
      await rm(created.filePath, { force: true });
      return;
    }
    const admin = new PrismaClient({ datasources: { db: { url: created.adminUrl } } });
    await admin.$executeRawUnsafe(`DROP DATABASE \`${created.database}\``);
    await admin.$disconnect();
  };
}
