import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { passwordProblem } from "@/lib/account/password-policy";
import { describeUserAgent } from "@/lib/account/sessions";
import { fromBase32, matchTotp, toBase32, totpCode, totpUri } from "@/lib/account/totp";
import { safeCallbackPath } from "@/lib/auth/public-pages";
import { renderEmail } from "@/lib/email/message";
import { emailTransport } from "@/lib/email/transport";
import { clientAddress } from "@/lib/ratelimit";

vi.mock("@/lib/prisma", () => ({ isDatabaseEnabled: true, prisma: {} }));

describe("password policy", () => {
  it.each(["olive-tractor-91", "four unrelated short words", "Zr7!mQ2p#Lw9", "contraseña más larga"])("accepts %s", (password) =>
    expect(passwordProblem(password)).toBeNull(),
  );

  it.each([
    "short-pass",
    "password1234",
    "PasswordPassword",
    "Password!!!!!1",
    "aaaaaaaaaaaa",
    "abcabcabcabc",
    "123456789012",
    "abcdefghijklm",
    "qwertyuiop123",
    "devlogia2026!",
    "é".repeat(40),
  ])("refuses %s", (password) => expect(passwordProblem(password)).toEqual(expect.any(String)));

  it("refuses the own address", () => {
    expect(passwordProblem("ada.lovelace1815", "ada.lovelace@example.com")).toMatch(/email address/);
    expect(passwordProblem("ada.lovelace1815", "someone@example.com")).toBeNull();
  });
});

describe("one-time codes", () => {
  // The test vectors of RFC 6238 for SHA-1, cut to six digits.
  const secret = toBase32(Buffer.from("12345678901234567890"));
  it.each([
    [59, "287082"],
    [1111111109, "081804"],
    [1234567890, "005924"],
    [20000000000, "353130"],
  ])("at %d seconds", (seconds, code) => expect(totpCode(secret, Math.floor(seconds / 30))).toBe(code));

  it("accepts the neighbours of the current step, but none that was used", () => {
    const now = 1_700_000_000_000;
    const step = Math.floor(now / 30_000);
    expect(matchTotp(secret, totpCode(secret, step), null, now)).toBe(step);
    expect(matchTotp(secret, totpCode(secret, step - 1), null, now)).toBe(step - 1);
    expect(matchTotp(secret, totpCode(secret, step + 1), null, now)).toBe(step + 1);
    expect(matchTotp(secret, totpCode(secret, step - 2), null, now)).toBeNull();
    expect(matchTotp(secret, totpCode(secret, step), step, now)).toBeNull();
    expect(matchTotp(secret, "", null, now)).toBeNull();
  });

  it("round-trips base32 and names the account in the QR code", () => {
    expect(fromBase32(secret).toString()).toBe("12345678901234567890");
    const uri = new URL(totpUri(secret, "ada@example.com", "Devlogia"));
    expect(uri.href).toContain("otpauth://totp/Devlogia:ada%40example.com");
    expect(uri.searchParams.get("secret")).toBe(secret);
  });
});

describe("where to go after signing in", () => {
  it.each([
    ["/admin/posts?status=DRAFT", "/admin/posts?status=DRAFT"],
    ["http://localhost:3001/admin/posts", "/admin/posts"],
    [null, "/admin/dashboard"],
    ["https://evil.example/admin/posts", "/admin/posts"],
    ["//evil.example", "/admin/dashboard"],
    ["/\\evil.example", "/admin/dashboard"],
    ["javascript:alert(1)", "/admin/dashboard"],
    ["/admin/login?callbackUrl=/x", "/admin/dashboard"],
  ])("%s leads to %s", (value, path) => expect(safeCallbackPath(value)).toBe(path));
});

describe("the address of a client", () => {
  afterEach(() => vi.unstubAllEnvs());
  const from = (forwarded: string, hops?: string) => {
    if (hops !== undefined) vi.stubEnv("TRUSTED_PROXY_HOPS", hops);
    return clientAddress(new Headers({ "x-forwarded-for": forwarded }));
  };

  it("ignores what the client wrote into the header itself", () => {
    expect(from("1.1.1.1, 203.0.113.7")).toBe("203.0.113.7");
    expect(from("203.0.113.7")).toBe("203.0.113.7");
    expect(from("1.1.1.1, 203.0.113.7, 10.0.0.2", "2")).toBe("203.0.113.7");
    expect(from("1.1.1.1", "0")).toBeNull();
  });
});

describe("email", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  const message = {
    subject: "Hello\r\nBcc: everybody@example.com",
    heading: "<script>alert(1)</script>",
    paragraphs: ["Tom & Jerry"],
    action: { label: "Open", url: "https://example.com/?a=1&b=\"2\"" },
    footer: "Bye",
  };

  it("escapes everything and keeps the subject on one line", () => {
    const email = renderEmail(message, "Devlogia");
    expect(email.subject).toBe("Hello Bcc: everybody@example.com");
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("Tom &#38; Jerry");
    expect(email.html).toContain('href="https://example.com/?a=1&#38;b=&#34;2&#34;"');
    expect(email.text).toContain('https://example.com/?a=1&b="2"');
  });

  it("chooses a transport, and none in production without a provider", () => {
    vi.stubEnv("EMAIL_PROVIDER", "");
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("EMAIL_FROM", "Devlogia <hello@example.com>");
    expect(emailTransport()?.name).toBe("log");
    vi.stubEnv("NODE_ENV", "production");
    expect(emailTransport()).toBeNull();
    vi.stubEnv("RESEND_API_KEY", "key");
    expect(emailTransport()?.name).toBe("resend");
    vi.stubEnv("EMAIL_FROM", "");
    expect(emailTransport()).toBeNull();
  });

  it("writes local emails to files", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "devlogia-mail-"));
    vi.stubEnv("EMAIL_PROVIDER", "log");
    vi.stubEnv("EMAIL_LOG_DIR", directory);
    await emailTransport()!.send({ ...renderEmail(message, "Devlogia"), id: "msg_2", to: "ada@example.com" });
    const [file] = await readdir(directory);
    expect(JSON.parse(await readFile(path.join(directory, file), "utf8"))).toMatchObject({ id: "msg_2", to: "ada@example.com" });
    await rm(directory, { recursive: true });
  });

  it("sends through Resend and tells temporary from permanent failures", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "resend");
    vi.stubEnv("RESEND_API_KEY", "key");
    vi.stubEnv("EMAIL_FROM", "Devlogia <hello@example.com>");
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const send = () => emailTransport()!.send({ ...renderEmail(message, "Devlogia"), id: "msg_1", to: "ada@example.com" });

    fetchMock.mockResolvedValueOnce(Response.json({ id: "re_1" }));
    expect(await send()).toEqual({ ok: true, error: null });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init?.headers).toMatchObject({ Authorization: "Bearer key", "Idempotency-Key": "msg_1" });
    expect(JSON.parse(String(init?.body))).toMatchObject({ to: ["ada@example.com"], from: "Devlogia <hello@example.com>" });

    fetchMock.mockResolvedValueOnce(Response.json({ message: "Invalid `to` field" }, { status: 422 }));
    expect(await send()).toMatchObject({ ok: false, isPermanent: true, error: expect.stringContaining("Invalid `to` field") });
    fetchMock.mockResolvedValueOnce(new Response("", { status: 503 }));
    expect(await send()).toMatchObject({ ok: false, isPermanent: false });
    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    expect(await send()).toMatchObject({ ok: false, error: expect.stringMatching(/^The email provider could not be reached: ./) });
  });
});

it("names devices", () => {
  const chrome = "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";
  expect(describeUserAgent(chrome)).toBe("Chrome on Windows");
  expect(describeUserAgent(`${chrome} Edg/140.0`)).toBe("Edge on Windows");
  expect(describeUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit Version/19 Safari/604")).toBe("Safari on iOS");
  expect(describeUserAgent("curl/8")).toBe("Unknown browser");
  expect(describeUserAgent(null)).toBe("Unknown device");
});
