import { createCipheriv, randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { decrypt, encrypt, isEncrypted } from "@/lib/security/encryption";

const key = (fill: number) => Buffer.alloc(32, fill).toString("base64");

describe("column encryption", () => {
  beforeEach(() => {
    vi.stubEnv("DATA_ENCRYPTION_KEY", key(1));
    vi.stubEnv("AUDIT_ENCRYPTION_KEY", "");
    vi.stubEnv("AUTH_SECRET", "");
    vi.stubEnv("NEXTAUTH_SECRET", "");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("encrypts and decrypts strings", () => {
    for (const payload of ["sensitive audit trail", "", "ünïcode 🔐"]) {
      const encrypted = encrypt("ai-audit", payload);
      expect(encrypted).not.toContain(payload || "never");
      expect(isEncrypted(encrypted)).toBe(true);
      expect(decrypt("ai-audit", encrypted)).toEqual(payload);
    }
    expect(encrypt("mfa", "same")).not.toBe(encrypt("mfa", "same"));
  });

  it("refuses changed values and values made for something else", () => {
    const encrypted = encrypt("mfa", "secret");
    const [version, iv, ciphertext, tag] = encrypted.split(":");
    const changed = Buffer.from(ciphertext, "base64");
    changed[0] ^= 1;
    expect(() => decrypt("mfa", [version, iv, changed.toString("base64"), tag].join(":"))).toThrow(/cannot be decrypted/);
    expect(() => decrypt("email", encrypted)).toThrow(/cannot be decrypted/);
    expect(() => decrypt("mfa", "plain text")).toThrow(/not encrypted/);
  });

  it("reads old values after a rotation", () => {
    const old = encrypt("mfa", "secret");
    vi.stubEnv("DATA_ENCRYPTION_KEY", `${key(2)}, ${key(1)}`);
    expect(decrypt("mfa", old)).toBe("secret");
    const fresh = encrypt("mfa", "secret");
    vi.stubEnv("DATA_ENCRYPTION_KEY", key(2));
    expect(decrypt("mfa", fresh)).toBe("secret");
    expect(() => decrypt("mfa", old)).toThrow();
  });

  it("falls back to the auth secret, also after a key is added", () => {
    vi.stubEnv("DATA_ENCRYPTION_KEY", "");
    expect(() => encrypt("mfa", "secret")).toThrow(/DATA_ENCRYPTION_KEY or AUTH_SECRET/);
    vi.stubEnv("AUTH_SECRET", "some-long-secret");
    const derived = encrypt("mfa", "secret");
    vi.stubEnv("DATA_ENCRYPTION_KEY", key(3));
    expect(decrypt("mfa", derived)).toBe("secret");
  });

  it("reads the format and the variable of the first version", () => {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", Buffer.alloc(32, 7), iv);
    const body = Buffer.concat([cipher.update("old excerpt"), cipher.final()]);
    const value = ["v1", ...[iv, body, cipher.getAuthTag()].map((part) => part.toString("base64"))].join(":");
    vi.stubEnv("DATA_ENCRYPTION_KEY", "");
    vi.stubEnv("AUDIT_ENCRYPTION_KEY", key(7));
    expect(decrypt("ai-audit", value)).toBe("old excerpt");
  });

  it("says what is wrong with a key", () => {
    vi.stubEnv("DATA_ENCRYPTION_KEY", "too-short");
    expect(() => encrypt("mfa", "x")).toThrow(/32 bytes/);
  });
});
