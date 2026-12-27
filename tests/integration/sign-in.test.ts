import type { Account, Session, User } from "next-auth";
import type { JWT } from "next-auth/jwt";
import { describe, expect, test, vi } from "vitest";

import { hashPassword } from "@/lib/account/password";
import { authOptions, loadActiveUser } from "@/lib/auth";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { latestFeedback, latestFeedbackFor } from "@/lib/cms/feedback";

import { auditActions, createUser, prisma, unique } from "./helpers/fixtures";
import { signIn, signOut } from "./helpers/session";

vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "Firefox", "x-forwarded-for": "203.0.113.7" }) }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));

const provider = authOptions.providers[0] as unknown as { options: { authorize(credentials: unknown): Promise<User | null> } };
const authorize = (credentials: unknown) => provider.options.authorize(credentials);
const { jwt, session, signIn: mayEnter } = authOptions.callbacks!;
const credentials = { type: "credentials", provider: "credentials" } as Account;
const newToken = (user: User) => jwt!({ token: {}, user, account: credentials } as never);
const readToken = (token: JWT) => jwt!({ token } as never);

async function withPassword() {
  const password = unique("a-long-password");
  const user = await createUser("editor", { passwordHash: await hashPassword(password), name: "Edi" });
  return { user, password };
}

describe("the cookie", () => {
  test("a right password gives one that knows the account and nothing else", async () => {
    const { user, password } = await withPassword();
    const entered = await authorize({ email: ` ${user.email.toUpperCase()} `, password });
    expect(entered).toMatchObject({ id: user.id });
    expect(await mayEnter!({ user: entered, account: credentials } as never)).toBe(true);

    const token = await newToken(entered!);
    expect(token).toEqual({ sub: user.id, sid: expect.any(String), ver: 0 });
    expect(await prisma.userSession.findUniqueOrThrow({ where: { id: String(token.sid) } })).toMatchObject({ userId: user.id, userAgent: "Firefox" });
    expect(await auditActions(user.id)).toContain("auth:login");

    const known = await readToken(token);
    expect(known).toMatchObject({ role: "editor", name: "Edi", isActive: true });
    const seen = (await session!({ session: { expires: "2099" } as Session, token: known } as never)) as Session;
    expect(seen.user).toEqual({ id: user.id, email: user.email, name: "Edi", role: "editor", isActive: true, sessionId: token.sid });
  });

  test("ends with the session, a new password and the account", async () => {
    const { user, password } = await withPassword();
    const token = await newToken((await authorize({ email: user.email, password }))!);
    const isActive = async () => (await readToken(token)).isActive;
    expect(await isActive()).toBe(true);

    await prisma.user.update({ where: { id: user.id }, data: { tokenVersion: { increment: 1 } } });
    expect(await isActive()).toBe(false);
    await prisma.user.update({ where: { id: user.id }, data: { tokenVersion: 0, isActive: false } });
    expect(await isActive()).toBe(false);
    await prisma.user.update({ where: { id: user.id }, data: { isActive: true } });
    expect(await isActive()).toBe(true);
    await authOptions.events!.signOut!({ token } as never);
    expect(await isActive()).toBe(false);
    // One that was made up, or is from an older version.
    expect(await readToken({ sub: user.id })).toMatchObject({ isActive: false });
  });
});

test("wrong input and wrong passwords look the same", async () => {
  const { user } = await withPassword();
  for (const input of [undefined, {}, { email: "no address", password: "x" }, { email: user.email, password: "wrong" }, { email: `${unique("nobody")}@devlogia.test`, password: "wrong" }]) {
    await expect(authorize(input)).rejects.toThrow(/^INVALID$/);
  }
});

test("an account is loaded for an API key only while it is active", async () => {
  const { id, email } = await createUser("writer");
  expect(await loadActiveUser(id)).toEqual({ id, email, name: email, role: "writer", isActive: true });
  await prisma.user.update({ where: { id }, data: { isActive: false } });
  expect(await loadActiveUser(id)).toBeNull();
  expect(await loadActiveUser("missing")).toBeNull();
});

test("pages of the console send people to where they may be", async () => {
  signOut();
  await expect(requirePageAccess("post:view")).rejects.toThrow("redirect /admin/login");
  const writer = await createUser("writer");
  signIn(writer);
  await expect(requirePageAccess("user:list")).rejects.toThrow("redirect /admin/dashboard");
  expect(await requirePageAccess("post:view")).toMatchObject({ user: { id: writer.id }, scope: "own" });
  signIn(await createUser("editor"));
  expect(await requirePageAccess("post:view")).toMatchObject({ scope: "any" });
  expect(await requirePageAccess()).toMatchObject({ scope: "any" });
});

test("writers see what the last reviewer asked for", async () => {
  const id = unique("post");
  const ask = (feedback: string | null, minute: number) =>
    prisma.auditLog.create({ data: { action: "post:request_changes", targetId: id, meta: feedback === null ? {} : { feedback }, createdAt: new Date(Date.UTC(2026, 0, 1, 0, minute)) } });
  expect(await latestFeedback("post", id)).toBeNull();
  await ask("Shorter, please", 1);
  await ask("Now add a picture", 2);
  expect(await latestFeedback("post", id)).toEqual({ text: "Now add a picture", createdAt: "2026-01-01T00:02:00.000Z" });
  expect(await latestFeedbackFor([id, "other"])).toEqual(new Map([[id, "Now add a picture"]]));
  expect(await latestFeedbackFor([])).toEqual(new Map());
});
