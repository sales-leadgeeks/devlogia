import { createHmac, randomBytes } from "node:crypto";

import { safeEqual } from "@/lib/security/constant-time";

/** Time-based one-time passwords, RFC 6238, with the values every authenticator app uses. */
const STEP_SECONDS = 30;
const DIGITS = 6;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function toBase32(bytes: Uint8Array) {
  const bits = [...bytes].map((byte) => byte.toString(2).padStart(8, "0")).join("");
  return (bits.match(/.{1,5}/g) ?? []).map((group) => ALPHABET[Number.parseInt(group.padEnd(5, "0"), 2)]).join("");
}

export function fromBase32(value: string) {
  const bits = [...value.toUpperCase().replace(/[^A-Z2-7]/g, "")]
    .map((char) => ALPHABET.indexOf(char).toString(2).padStart(5, "0"))
    .join("");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
}

export const createTotpSecret = () => toBase32(randomBytes(20));

export function totpCode(secret: string, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", fromBase32(secret)).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const number = (digest.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS;
  return String(number).padStart(DIGITS, "0");
}

export const currentStep = (now = Date.now()) => Math.floor(now / 1000 / STEP_SECONDS);

/**
 * The time step a code belongs to, or null. One step before and after now is accepted for clocks
 * that are a little off. Steps up to `lastStep` are not: those codes were used already.
 */
export function matchTotp(secret: string, code: string, lastStep: number | null, now = Date.now()) {
  const digits = code.replace(/\s/g, "");
  const step = currentStep(now);
  return (
    [step, step - 1, step + 1].find(
      (candidate) => (lastStep === null || candidate > lastStep) && safeEqual(digits, totpCode(secret, candidate)),
    ) ?? null
  );
}

/** What the QR code contains. */
export function totpUri(secret: string, account: string, issuer: string) {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  return `otpauth://totp/${label}?${new URLSearchParams({ secret, issuer, algorithm: "SHA1", digits: String(DIGITS), period: String(STEP_SECONDS) })}`;
}
