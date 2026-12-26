import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { POST as acceptInviteRoute } from "@/app/api/account/invites/accept/route";
import { POST as changeEmail } from "@/app/api/account/email/route";
import { POST as confirmEmailRoute } from "@/app/api/account/email/confirm/route";
import { DELETE as disableMfa, POST as startMfa, PUT as finishMfa } from "@/app/api/account/mfa/route";
import { POST as renewCodes } from "@/app/api/account/mfa/recovery-codes/route";
import { POST as changePasswordRoute } from "@/app/api/account/password/route";
import { POST as requestReset } from "@/app/api/account/password-reset/route";
import { POST as confirmReset } from "@/app/api/account/password-reset/confirm/route";
import { DELETE as signOutAll } from "@/app/api/account/sessions/route";
import { DELETE as endSession } from "@/app/api/account/sessions/[id]/route";
import { DELETE as withdrawInvite } from "@/app/api/admin/invites/[id]/route";
import { GET as listInvites, POST as invite } from "@/app/api/admin/invites/route";
import { PATCH as updateUser } from "@/app/api/admin/users/[id]/route";
import { POST as helpUser } from "@/app/api/admin/users/[id]/security/route";
import { authenticate, lockDurationMs, type LoginFailure } from "@/lib/account/login";
import { signInWithOAuth } from "@/lib/account/oauth";
import { hashPassword, UNUSABLE_PASSWORD } from "@/lib/account/password";
import { createSession, loadSession } from "@/lib/account/sessions";
import { currentStep, totpCode } from "@/lib/account/totp";
import type { SessionUser } from "@/lib/api/handler";
import { authOptions } from "@/lib/auth";
import type { Role } from "@/lib/rbac";

import { emailsTo, lastLinkSecret } from "./helpers/email";
import { auditActions, createUser, prisma, unique } from "./helpers/fixtures";
import { runDeferredWork } from "./helpers/next";
import { call } from "./helpers/request";
import { signIn, signOut } from "./helpers/session";

const PASSWORD = "olive-tractor-91";
const NEW_PASSWORD = "copper-lantern-27";
const passwordHash = await hashPassword(PASSWORD);

const member = (role: Role = "writer", data: Parameters<typeof createUser>[1] = {}) => createUser(role, { passwordHash, ...data });
const row = (id: string) => prisma.user.findUniqueOrThrow({ where: { id } });
const minutesAgo = (count: number) => new Date(Date.now() - count * 60_000);

/** Each call comes from another address unless one is given, so only the account limit applies. */
const login = (email: string, password = PASSWORD, code?: string, ipAddress = unique("ip")) =>
  authenticate({ email, password, code, ipAddress });
const failure = async (attempt: Promise<unknown>): Promise<LoginFailure | "signed in"> =>
  attempt.then(
    () => "signed in",
    (error: { failure: LoginFailure }) => error.failure,
  );

beforeEach(() => vi.stubEnv("EMAIL_PROVIDER", "log"));
afterEach(() => vi.unstubAllEnvs());

describe("signing in", () => {
  test("accepts the right password and refuses everything else with the same answer", async () => {
    const user = await member();
    expect(await login(user.email)).toEqual({ id: user.id, email: user.email });
    expect(await failure(login(user.email, "wrong"))).toBe("INVALID");
    expect(await failure(login("nobody@devlogia.test"))).toBe("INVALID");
    expect(await failure(login((await member("writer", { isActive: false })).email))).toBe("INVALID");
    expect(await failure(login((await member("writer", { passwordHash: UNUSABLE_PASSWORD })).email, UNUSABLE_PASSWORD))).toBe("INVALID");
  });

  test("locks the account after five wrong attempts, for the right password too", async () => {
    const user = await member();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(await failure(login(user.email, "wrong"))).toBe("INVALID");
    }
    expect(await failure(login(user.email))).toBe("INVALID");
    expect(await auditActions(user.id)).toEqual(["auth:lockout"]);
    expect((await emailsTo(user.email)).map(({ kind }) => kind)).toEqual(["account-locked"]);

    await prisma.user.update({ where: { id: user.id }, data: { lockedUntil: minutesAgo(1) } });
    expect(await failure(login(user.email))).toBe("signed in");
    expect(await row(user.id)).toMatchObject({ failedLogins: 0, lockedUntil: null });
  });

  test("the pause doubles and ends at half an hour", () => {
    expect([4, 5, 6, 7, 50].map((count) => lockDurationMs(count) / 60_000)).toEqual([0, 1, 2, 4, 30]);
  });

  test("limits attempts per address over all accounts", async () => {
    vi.stubEnv("LOGIN_RATE_LIMIT", "3");
    const ip = unique("ip");
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect(await failure(login(`${unique("x")}@devlogia.test`, "guess", undefined, ip))).toBe("INVALID");
    }
    const user = await member();
    expect(await failure(login(user.email, PASSWORD, undefined, ip))).toBe("TOO_MANY_ATTEMPTS");
    expect(await failure(login(user.email))).toBe("signed in");
  });
});

describe("sessions", () => {
  type Token = Awaited<ReturnType<NonNullable<NonNullable<typeof authOptions.callbacks>["jwt"]>>>;
  const { jwt, session: toSession } = authOptions.callbacks!;
  const start = async (user: SessionUser) => jwt!({ token: {}, user: { id: user.id }, account: null } as never);
  const isValid = async (token: Token) => {
    const next = await jwt!({ token } as never);
    const session = await toSession!({ session: {}, token: next } as never);
    return (session as { user: SessionUser }).user.isActive;
  };

  test("a token works until its session, its account or its version ends", async () => {
    const user = await member("editor");
    const [first, second, third] = [await start(user), await start(user), await start(user)];
    expect(await isValid(first)).toBe(true);

    signIn({ ...user, sessionId: first.sid });
    expect((await call(endSession, { method: "DELETE", params: { id: first.sid! } })).status).toBe(200);
    expect(await isValid(first)).toBe(false);
    expect(await isValid(second)).toBe(true);

    expect((await call(signOutAll, { method: "DELETE" })).body.count).toBe(2);
    expect(await isValid(second)).toBe(false);
    expect(await isValid(third)).toBe(false);

    const late = await start(user);
    signIn(await createUser("superadmin"));
    const params = { id: user.id };
    await call(updateUser, { method: "PATCH", params, body: { isActive: false } });
    expect(await isValid(late)).toBe(false);
    await call(updateUser, { method: "PATCH", params, body: { isActive: true } });
    expect(await isValid(late)).toBe(false);
  });

  test("a token of another account, an expired one and one from before sessions existed do not work", async () => {
    const [user, other] = [await member(), await member()];
    const { sessionId, tokenVersion } = await createSession(user.id, { userAgent: null, ipAddress: null });
    expect(await loadSession({ userId: user.id, sessionId, tokenVersion })).toMatchObject({ id: user.id, role: "writer" });
    expect(await loadSession({ userId: other.id, sessionId, tokenVersion })).toBeNull();
    await prisma.userSession.update({ where: { id: sessionId }, data: { expiresAt: minutesAgo(1) } });
    expect(await loadSession({ userId: user.id, sessionId, tokenVersion })).toBeNull();
    expect(await isValid({ sub: user.id, role: "superadmin", isActive: true })).toBe(false);
  });

  test("nobody can end the session of somebody else", async () => {
    const victim = await member();
    const { sessionId } = await createSession(victim.id, { userAgent: null, ipAddress: null });
    signIn(await member("superadmin"));
    expect((await call(endSession, { method: "DELETE", params: { id: sessionId } })).status).toBe(404);
  });

  test("a new role applies to the running session", async () => {
    const user = await member("writer");
    const token = await start(user);
    signIn(await createUser("superadmin"));
    await call(updateUser, { method: "PATCH", params: { id: user.id }, body: { role: "viewer" } });
    expect((await jwt!({ token } as never)).role).toBe("viewer");
  });
});

describe("password reset", () => {
  const request = async (email: string) => {
    const response = await call(requestReset, { body: { email } });
    await runDeferredWork();
    return response;
  };

  test("answers the same for unknown addresses and sends a link only to accounts", async () => {
    const user = await member();
    const unknown = await request("nobody@devlogia.test");
    const known = await request(user.email.toUpperCase());
    expect(known.status).toBe(200);
    expect(known.body).toEqual(unknown.body);
    expect(await emailsTo("nobody@devlogia.test")).toEqual([]);
    const [email] = await emailsTo(user.email);
    expect(email.text).toContain("https://devlogia.test/admin/reset-password?token=");
    const stored = await prisma.accountToken.findFirstOrThrow({ where: { userId: user.id } });
    expect(JSON.stringify(stored)).not.toContain(await lastLinkSecret(user.email));
  });

  test("sets the password once, ends all sessions and the lock", async () => {
    const user = await member("writer", { failedLogins: 9, lockedUntil: new Date(Date.now() + 60_000) });
    const { sessionId, tokenVersion } = await createSession(user.id, { userAgent: null, ipAddress: null });
    await request(user.email);
    const body = { token: await lastLinkSecret(user.email), password: NEW_PASSWORD };

    const results = await Promise.all([call(confirmReset, { body }), call(confirmReset, { body })]);
    expect(results.map(({ status }) => status).sort()).toEqual([200, 400]);
    expect(await failure(login(user.email, NEW_PASSWORD))).toBe("signed in");
    expect(await failure(login(user.email, PASSWORD))).toBe("INVALID");
    expect(await loadSession({ userId: user.id, sessionId, tokenVersion })).toBeNull();
    expect((await emailsTo(user.email)).at(-1)?.kind).toBe("password-changed");
  });

  test("only the latest link works, and only for a while", async () => {
    const user = await member();
    await request(user.email);
    const old = await lastLinkSecret(user.email);
    await request(user.email);
    const latest = await lastLinkSecret(user.email);
    expect((await call(confirmReset, { body: { token: old, password: NEW_PASSWORD } })).status).toBe(400);
    await prisma.accountToken.updateMany({ where: { userId: user.id }, data: { expiresAt: minutesAgo(1) } });
    expect((await call(confirmReset, { body: { token: latest, password: NEW_PASSWORD } })).status).toBe(400);
  });

  test("a weak password is refused and leaves the link usable", async () => {
    const user = await member("writer", { email: `${unique("maximilian.example")}@devlogia.test` });
    await request(user.email);
    const token = await lastLinkSecret(user.email);
    for (const password of ["short", "passwordpassword", "aaaaaaaaaaaaaaaa"]) {
      const response = await call(confirmReset, { body: { token, password } });
      expect(response.status, password).toBe(400);
      expect(response.body.issues[0].path).toBe("password");
    }
    expect((await call(confirmReset, { body: { token, password: NEW_PASSWORD } })).status).toBe(200);
  });

  test("a link for one purpose does not work for another", async () => {
    const user = await member();
    await request(user.email);
    const token = await lastLinkSecret(user.email);
    expect((await call(confirmEmailRoute, { body: { token } })).status).toBe(400);
    expect((await call(acceptInviteRoute, { body: { token, password: NEW_PASSWORD } })).status).toBe(400);
  });

  test("sends at most three emails to one address", async () => {
    const user = await member();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await request(user.email);
    }
    expect(await emailsTo(user.email)).toHaveLength(3);
  });

  test("says so when the site cannot send email", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "none");
    expect((await call(requestReset, { body: { email: "a@devlogia.test" } })).status).toBe(503);
  });
});

describe("changing the own account", () => {
  test("a new password needs the old one and ends other sessions only", async () => {
    const user = await member();
    const client = { userAgent: null, ipAddress: null };
    const [here, there] = [await createSession(user.id, client), await createSession(user.id, client)];
    signIn({ ...user, sessionId: here.sessionId });

    const wrong = await call(changePasswordRoute, { body: { currentPassword: "nope", password: NEW_PASSWORD } });
    expect(wrong).toMatchObject({ status: 400, body: { issues: [{ path: "password" }] } });
    expect((await call(changePasswordRoute, { body: { currentPassword: PASSWORD, password: NEW_PASSWORD } })).status).toBe(200);
    expect(await loadSession({ userId: user.id, ...here })).not.toBeNull();
    expect(await loadSession({ userId: user.id, ...there })).toBeNull();
    expect(await failure(login(user.email, NEW_PASSWORD))).toBe("signed in");
  });

  test("a new address counts once it is confirmed, and the old one hears about it", async () => {
    const user = await member();
    const taken = await member();
    const next = `${unique("new")}@devlogia.test`;
    signIn(user);
    expect((await call(changeEmail, { body: { email: taken.email, password: PASSWORD } })).status).toBe(400);
    expect((await call(changeEmail, { body: { email: next, password: "wrong" } })).status).toBe(400);
    expect((await call(changeEmail, { body: { email: next, password: PASSWORD } })).status).toBe(200);
    expect((await row(user.id)).email).toBe(user.email);

    signOut();
    const token = await lastLinkSecret(next);
    expect((await call(confirmEmailRoute, { body: { token } })).body).toEqual({ success: true, email: next });
    expect(await row(user.id)).toMatchObject({ email: next, emailVerifiedAt: expect.any(Date) });
    expect((await emailsTo(user.email)).at(-1)?.kind).toBe("email-changed");
    expect((await call(confirmEmailRoute, { body: { token } })).status).toBe(400);
  });

  test("an address taken in the meantime is refused", async () => {
    const user = await member();
    const next = `${unique("race")}@devlogia.test`;
    signIn(user);
    await call(changeEmail, { body: { email: next, password: PASSWORD } });
    await member("writer", { email: next });
    expect((await call(confirmEmailRoute, { body: { token: await lastLinkSecret(next) } })).status).toBe(409);
  });
});

describe("two-factor authentication", () => {
  async function withMfa() {
    const user = await member();
    signIn(user);
    const { body } = await call(startMfa, { body: { password: PASSWORD } });
    const enabled = await call(finishMfa, { method: "PUT", body: { code: totpCode(body.secret, currentStep()) } });
    // The code that finished the setup counts as used. Tests want one for right now.
    await prisma.user.update({ where: { id: user.id }, data: { mfaLastStep: null } });
    return { user, secret: body.secret as string, uri: body.uri as string, codes: enabled.body.recoveryCodes as string[] };
  }
  const now = (secret: string) => totpCode(secret, currentStep());

  test("is on only after a first right code, and stores no secret in plain text", async () => {
    const user = await member();
    signIn(user);
    expect((await call(startMfa, { body: { password: "wrong" } })).status).toBe(400);
    const { body } = await call(startMfa, { body: { password: PASSWORD } });
    expect(await failure(login(user.email))).toBe("signed in");
    expect((await call(finishMfa, { method: "PUT", body: { code: "000000" } })).status).toBe(400);
    const done = await call(finishMfa, { method: "PUT", body: { code: now(body.secret) } });
    expect(done.body.recoveryCodes).toHaveLength(10);
    expect((await row(user.id)).mfaSecret).not.toContain(body.secret);
    expect(await failure(login(user.email))).toBe("CODE_REQUIRED");
    expect((await call(startMfa, { body: { password: PASSWORD } })).status).toBe(409);
  });

  test("a code works once, also for two simultaneous sign-ins", async () => {
    const { user, secret } = await withMfa();
    const code = now(secret);
    const results = await Promise.all([failure(login(user.email, PASSWORD, code)), failure(login(user.email, PASSWORD, code))]);
    expect(results.sort()).toEqual(["CODE_INVALID", "signed in"]);
    expect(await failure(login(user.email, PASSWORD, code))).toBe("CODE_INVALID");
  });

  test("the password is checked first, and wrong codes lock the account", async () => {
    const { user, secret } = await withMfa();
    expect(await failure(login(user.email, "wrong"))).toBe("INVALID");
    for (let attempt = 0; attempt < 4; attempt += 1) {
      expect(await failure(login(user.email, PASSWORD, "123456"))).toBe("CODE_INVALID");
    }
    expect(await failure(login(user.email, PASSWORD, now(secret)))).toBe("INVALID");
  });

  test("recovery codes work once and can be replaced", async () => {
    const { user, secret, codes } = await withMfa();
    expect(await failure(login(user.email, PASSWORD, codes[0].toUpperCase().replaceAll("-", " ")))).toBe("signed in");
    expect(await failure(login(user.email, PASSWORD, codes[0]))).toBe("CODE_INVALID");
    const renewed = await call(renewCodes, { body: { password: PASSWORD, code: now(secret) } });
    expect(renewed.body.recoveryCodes).toHaveLength(10);
    expect(await failure(login(user.email, PASSWORD, codes[1]))).toBe("CODE_INVALID");
    expect(await failure(login(user.email, PASSWORD, renewed.body.recoveryCodes[0]))).toBe("signed in");
  });

  test("turning it off needs password and code", async () => {
    const { user, secret } = await withMfa();
    const off = (body: object) => call(disableMfa, { method: "DELETE", body });
    expect((await off({ password: "wrong", code: now(secret) })).status).toBe(400);
    expect((await off({ password: PASSWORD, code: "123456" })).status).toBe(400);
    expect((await off({ password: PASSWORD, code: now(secret) })).status).toBe(200);
    expect(await failure(login(user.email))).toBe("signed in");
    expect(await prisma.recoveryCode.count({ where: { userId: user.id } })).toBe(0);
  });

  test("recovery codes still open the account when the encryption key is lost", async () => {
    const { user, codes } = await withMfa();
    await prisma.user.update({ where: { id: user.id }, data: { mfaSecret: "v2:AAAA:AAAA:AAAAAAAAAAAAAAAAAAAAAA==" } });
    expect(await failure(login(user.email, PASSWORD, "123456"))).toBe("CODE_INVALID");
    expect(await failure(login(user.email, PASSWORD, codes[2]))).toBe("signed in");
  });
});

describe("invites", () => {
  const inviteAs = async (role: Role, body: { email: string; role: Role }) => {
    const actor = await createUser(role);
    signIn(actor);
    return { actor, response: await call(invite, { body }) };
  };
  const address = () => `${unique("invitee")}@devlogia.test`;

  test("creates an account with the invited role and a confirmed address", async () => {
    const email = address();
    const { response } = await inviteAs("tenantAdmin", { email, role: "editor" });
    expect(response).toMatchObject({ status: 201, body: { emailSent: true, invite: { email, role: "editor" } } });
    const token = await lastLinkSecret(email);
    expect(response.body.url).toContain(token);
    expect((await call(listInvites)).body.invites.map((entry: { email: string }) => entry.email)).toContain(email);

    signOut();
    const body = { token, password: PASSWORD, name: "Ada" };
    const results = await Promise.all([call(acceptInviteRoute, { body }), call(acceptInviteRoute, { body })]);
    expect(results.map(({ status }) => status).sort()).toEqual([201, 400]);
    const user = await prisma.user.findUniqueOrThrow({ where: { email }, include: { roles: { include: { role: true } } } });
    expect(user).toMatchObject({ name: "Ada", emailVerifiedAt: expect.any(Date), roles: [{ role: { name: "EDITOR" } }] });
    expect(await failure(login(email))).toBe("signed in");
  });

  test("nobody invites above their own reach, and existing accounts are not invited", async () => {
    for (const role of ["admin", "editor", "writer", "viewer"] as Role[]) {
      expect((await inviteAs(role, { email: address(), role: "viewer" })).response.status).toBe(403);
    }
    expect((await inviteAs("tenantAdmin", { email: address(), role: "admin" })).response.status).toBe(403);
    expect((await inviteAs("superadmin", { email: address(), role: "superadmin" })).response.status).toBe(400);
    const existing = await member();
    expect((await inviteAs("superadmin", { email: existing.email, role: "viewer" })).response.status).toBe(409);
  });

  test("a withdrawn invite and an older link do not work", async () => {
    const email = address();
    await inviteAs("superadmin", { email, role: "admin" });
    const first = await lastLinkSecret(email);
    const { response } = await inviteAs("superadmin", { email, role: "admin" });
    expect((await call(acceptInviteRoute, { body: { token: first, password: PASSWORD } })).status).toBe(400);

    const params = { id: response.body.invite.id };
    signIn(await createUser("tenantAdmin"));
    expect((await call(withdrawInvite, { method: "DELETE", params })).status).toBe(403);
    signIn(await createUser("superadmin"));
    expect((await call(withdrawInvite, { method: "DELETE", params })).status).toBe(200);
    expect((await call(withdrawInvite, { method: "DELETE", params })).status).toBe(404);
    const token = await lastLinkSecret(email);
    expect((await call(acceptInviteRoute, { body: { token, password: PASSWORD } })).status).toBe(400);
  });
});

describe("help from an administrator", () => {
  const help = (id: string, action: string) => call(helpUser, { params: { id }, body: { action } });

  test("gives a reset link, removes a lost second factor and signs out", async () => {
    const user = await member("writer", { mfaSecret: "x", mfaEnabledAt: new Date() });
    const session = await createSession(user.id, { userAgent: null, ipAddress: null });
    signIn(await createUser("tenantAdmin"));

    expect((await help(user.id, "reset_mfa")).status).toBe(200);
    expect(await failure(login(user.email))).toBe("signed in");
    expect((await help(user.id, "sign_out")).status).toBe(200);
    expect(await loadSession({ userId: user.id, ...session })).toBeNull();
    const { body } = await help(user.id, "reset_link");
    const token = new URL(body.url).searchParams.get("token");
    expect((await call(confirmReset, { body: { token, password: NEW_PASSWORD } })).status).toBe(200);
  });

  test("not for accounts that hold more rights", async () => {
    const superadmin = await member("superadmin");
    const actor = await createUser("tenantAdmin");
    signIn(actor);
    for (const action of ["reset_link", "reset_mfa", "sign_out"]) {
      expect((await help(superadmin.id, action)).status).toBe(403);
    }
    expect((await help(actor.id, "reset_link")).status).toBe(403);
  });
});

describe("GitHub and Google", () => {
  const google = (email: string, isVerified = true, id = unique("google")) =>
    signInWithOAuth({ provider: "google", type: "oauth", providerAccountId: id }, { email, email_verified: isVerified } as never);
  const github = (emails: object[], id = unique("github")) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json(emails));
    return signInWithOAuth({ provider: "github", type: "oauth", providerAccountId: id, access_token: "t" }, {});
  };
  afterEach(() => vi.restoreAllMocks());

  test("opens an existing account and remembers the link when the address changes", async () => {
    const user = await member();
    const id = unique("google");
    expect(await google(user.email.toUpperCase(), true, id)).toEqual({ userId: user.id });
    expect(await google("other@example.com", true, id)).toEqual({ userId: user.id });
    expect(await auditActions(user.id)).toEqual(["auth:oauth_link"]);
  });

  test("never trusts an unverified address", async () => {
    const user = await member("superadmin");
    expect(await google(user.email, false)).toEqual({ failure: "OAuthEmailUnverified" });
    expect(await github([{ email: user.email, primary: true, verified: false }])).toEqual({ failure: "OAuthEmailUnverified" });
    const entry = { primary: false, verified: true };
    expect(await github([{ email: user.email, ...entry }])).toEqual({ failure: "OAuthEmailUnverified" });
    expect(await github([{ email: user.email, primary: true, verified: true }])).toEqual({ userId: user.id });
  });

  test("creates no accounts, except for invites", async () => {
    const email = `${unique("oauth")}@devlogia.test`;
    expect(await google(email)).toEqual({ failure: "OAuthNoAccount" });
    signIn(await createUser("superadmin"));
    await call(invite, { body: { email, role: "writer" } });
    const result = await google(email);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(result).toEqual({ userId: user.id });
    expect(await failure(login(email, UNUSABLE_PASSWORD))).toBe("INVALID");
  });

  test("is no way around a deactivation or a second factor", async () => {
    expect(await google((await member("writer", { isActive: false })).email)).toEqual({ failure: "OAuthNoAccount" });
    const secured = await member("writer", { mfaSecret: "x", mfaEnabledAt: new Date() });
    expect(await google(secured.email)).toEqual({ failure: "OAuthNeedsPassword" });
  });
});
