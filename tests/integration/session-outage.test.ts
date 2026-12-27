import type { JWT } from "next-auth/jwt";
import { afterEach, expect, test, vi } from "vitest";

import { authOptions } from "@/lib/auth";
import { createSession } from "@/lib/account/sessions";
import { prisma } from "@/lib/prisma";

import { createUser } from "./helpers/fixtures";

const jwt = (token: JWT) => authOptions.callbacks!.jwt!({ token } as never) as Promise<JWT>;
const sessionOf = async (token: JWT) => authOptions.callbacks!.session!({ session: { expires: "", user: {} }, token } as never);

afterEach(() => vi.restoreAllMocks());

test("a database that does not answer signs nobody out", async () => {
  const user = await createUser("writer");
  const { sessionId, tokenVersion } = await createSession(user.id, { userAgent: null, ipAddress: null });
  const token = { sub: user.id, sid: sessionId, ver: tokenVersion };
  expect(await sessionOf(await jwt(token))).toMatchObject({ isUnknown: false, user: { isActive: true } });

  vi.spyOn(prisma.userSession, "findUnique").mockRejectedValue(new Error("Can't reach database server"));
  vi.spyOn(prisma.userSession, "findFirst").mockRejectedValue(new Error("Can't reach database server"));
  const during = await jwt(token);
  expect(await sessionOf(during)).toMatchObject({ isUnknown: true, user: { isActive: false } });

  // The cookie may have been written in the meantime. It works again afterwards.
  vi.restoreAllMocks();
  expect(await sessionOf(await jwt(during))).toMatchObject({ isUnknown: false, user: { isActive: true } });

  await prisma.userSession.delete({ where: { id: sessionId } });
  expect(await sessionOf(await jwt(token))).toMatchObject({ isUnknown: false, user: { isActive: false } });
});
