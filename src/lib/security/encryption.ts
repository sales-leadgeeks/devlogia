import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

import { authSecret } from "@/lib/security/auth-secret";

/**
 * Encrypts single database columns with AES-256-GCM.
 *
 * `DATA_ENCRYPTION_KEY` holds one or more base64 keys of 32 bytes, separated by commas. The first
 * encrypts, all of them decrypt. To rotate, put the new key in front and keep the old one until its
 * data is gone. `AUDIT_ENCRYPTION_KEY` is the former name and still works.
 *
 * Without a key, one is derived from the auth secret. That protects backups and database access just
 * as well, but changing the auth secret then makes the encrypted data unreadable.
 */

/** What a value is for. Part of the ciphertext, so a value copied to another column does not decrypt. */
export type EncryptionPurpose = "ai-audit" | "email" | "mfa";

const ALGORITHM = "aes-256-gcm";

function parseKeys(value: string) {
  return value
    .split(",")
    .map((key) => key.trim())
    .filter(Boolean)
    .map((key) => {
      const bytes = Buffer.from(key, "base64");
      if (bytes.length !== 32) {
        throw new Error("DATA_ENCRYPTION_KEY must contain base64-encoded keys of 32 bytes");
      }
      return bytes;
    });
}

export function hasDedicatedEncryptionKey() {
  return Boolean(process.env.DATA_ENCRYPTION_KEY || process.env.AUDIT_ENCRYPTION_KEY);
}

function loadKeys(): Buffer[] {
  const configured = process.env.DATA_ENCRYPTION_KEY || process.env.AUDIT_ENCRYPTION_KEY;
  const secret = authSecret();
  // Listed last, so values from before a key was configured stay readable.
  const derived = secret ? [Buffer.from(hkdfSync("sha256", secret, "", "devlogia data encryption", 32))] : [];
  const keys = [...(configured ? parseKeys(configured) : []), ...derived];
  if (keys.length === 0) {
    throw new Error("Set DATA_ENCRYPTION_KEY or AUTH_SECRET to encrypt data");
  }
  return keys;
}

export function encrypt(purpose: EncryptionPurpose, plaintext: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, loadKeys()[0], iv).setAAD(Buffer.from(purpose));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return ["v2", ...[iv, ciphertext, cipher.getAuthTag()].map((part) => part.toString("base64"))].join(":");
}

export function isEncrypted(value: string) {
  return /^v[12]:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]*:[A-Za-z0-9+/=]+$/.test(value);
}

/** Throws when no key fits or the value was changed. */
export function decrypt(purpose: EncryptionPurpose, value: string) {
  if (!isEncrypted(value)) {
    throw new Error("The value is not encrypted");
  }
  const [version, iv, ciphertext, tag] = value.split(":");
  for (const key of loadKeys()) {
    const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(iv, "base64"));
    if (version === "v2") {
      decipher.setAAD(Buffer.from(purpose));
    }
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    try {
      return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64")), decipher.final()]).toString("utf8");
    } catch {
      // Another key may fit.
    }
  }
  throw new Error("The value cannot be decrypted with the configured keys");
}
