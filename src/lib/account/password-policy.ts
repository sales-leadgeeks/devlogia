/**
 * What makes a password acceptable. Shared with the browser, which shows the same answer while
 * somebody types. It follows NIST SP 800-63B: length and a blocklist, no rules about character
 * classes, because those lead to "Password1!".
 */

export const MIN_PASSWORD_LENGTH = 12;
/** bcrypt ignores everything after 72 bytes. */
const MAX_PASSWORD_BYTES = 72;

/** What people reach for first when twelve characters are required. Compared without case, digits at the end and symbols. */
const COMMON = new Set([
  "password", "passwordpassword", "passwort", "qwertyuiop", "qwertyuiopasdf", "qwerty", "qwertyqwerty", "asdfghjkl",
  "letmein", "letmeinplease", "welcome", "welcomewelcome", "iloveyou", "iloveyouiloveyou", "administrator", "admin",
  "adminadmin", "adminadminadmin", "changeme", "changemenow", "changemeplease", "football", "basketball", "baseball",
  "princess", "sunshine", "superman", "batman", "dragon", "monkey", "master", "shadow", "michael", "jennifer", "trustno",
  "starwars", "whatever", "computer", "internet", "secret", "secretsecret", "supersecret", "topsecret", "login",
  "loginlogin", "devlogia", "devlogiadevlogia", "devlogiaadmin", "correcthorsebatterystaple", "onetwothreefour",
  "thisisapassword", "mypassword", "newpassword", "temppassword", "temporary", "default", "defaultpassword", "testtest",
  "testpassword", "testing", "abcdefghijkl", "abcdefghijklm", "abcabcabcabc", "bismillah", "indonesia", "rahasia", "sayang",
]);

const isRepeated = (value: string) => /^(.{1,4})\1+$/.test(value);

function isSequence(value: string) {
  const steps = [...value].slice(1).map((char, index) => char.charCodeAt(0) - value.charCodeAt(index));
  return steps.length > 0 && (steps.every((step) => step === 1) || steps.every((step) => step === -1));
}

/** Why a password is not good enough, or null. */
export function passwordProblem(password: string, email?: string | null): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters. A few unrelated words are easy to remember.`;
  }
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) {
    return "Use a shorter password. Only the first 72 bytes would count.";
  }
  const lower = password.toLowerCase();
  const digits = lower.replace(/\D/g, "");
  const letters = lower.replace(/[^a-z]/g, "");
  const isOnlyDigits = digits.length === lower.length;
  if (COMMON.has(letters) || isRepeated(lower) || isSequence(lower) || (isOnlyDigits && (isRepeated(digits) || /^(0?1234567890?)+/.test(digits)))) {
    return "This password is among the first ones an attacker tries. Choose another one.";
  }
  const [name] = (email ?? "").toLowerCase().split("@");
  if (name.length >= 4 && letters.replace(/[^a-z]/g, "") === name.replace(/[^a-z]/g, "")) {
    return "Do not use your email address as your password.";
  }
  return null;
}
