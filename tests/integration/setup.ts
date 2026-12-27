import { afterAll, beforeEach, inject, vi } from "vitest";

// Must happen before any module reads it: src/lib/prisma.ts connects on import.
process.env.DATABASE_URL = inject("databaseUrl");
process.env.NEXTAUTH_SECRET = "integration-test-secret-0123456789abcdef";
process.env.NEXT_PUBLIC_APP_URL = "https://devlogia.test";

vi.mock("@/lib/auth", async (importOriginal) => {
  const { currentSession } = await import("./helpers/session");
  return { ...(await importOriginal<typeof import("@/lib/auth")>()), auth: async () => currentSession() };
});

// Next's request-scoped APIs do not exist outside a server.
vi.mock("next/cache", async () => {
  const { cacheCalls } = await import("./helpers/next");
  return {
    revalidatePath: (path: string) => void cacheCalls.push(path),
    revalidateTag: (tag: string) => void cacheCalls.push(`tag:${tag}`),
    unstable_cache: (load: unknown) => load,
  };
});
vi.mock("next/server", async (importOriginal) => {
  const { deferredWork } = await import("./helpers/next");
  return {
    ...(await importOriginal<typeof import("next/server")>()),
    after: (work: (() => unknown) | Promise<unknown>) => void deferredWork.push(work),
  };
});

beforeEach(async () => {
  const [{ signOut }, { cacheCalls, deferredWork }, { resetRateLimits }] = await Promise.all([
    import("./helpers/session"),
    import("./helpers/next"),
    import("@/lib/ratelimit"),
  ]);
  signOut();
  cacheCalls.length = 0;
  deferredWork.length = 0;
  resetRateLimits();
});

afterAll(async () => {
  const { prisma } = await import("@/lib/prisma");
  await prisma.$disconnect();
});
