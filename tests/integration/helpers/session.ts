import type { SessionUser } from "@/lib/api/handler";

let user: SessionUser | null = null;

export function currentSession() {
  return user ? { user, expires: "2099-01-01T00:00:00.000Z" } : null;
}

/** Every handler call after this is made by `next`, until `signOut()` or the end of the test. */
export function signIn(next: SessionUser) {
  user = next;
}

export function signOut() {
  user = null;
}
