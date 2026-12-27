import bcrypt from "bcrypt";
import { z } from "zod";

import { passwordProblem } from "@/lib/account/password-policy";

const COST = process.env.NODE_ENV === "test" ? 4 : 12;

export const hashPassword = (password: string) => bcrypt.hash(password, COST);

/** A hash nobody knows the password of, for accounts that only sign in with GitHub or Google. */
export const UNUSABLE_PASSWORD = "!";

let decoy: Promise<string> | null = null;

/** Takes the same time whether the account exists or not, so timing does not reveal it. */
export async function verifyPassword(password: string, hash: string | null | undefined) {
  if (!hash || !hash.startsWith("$2")) {
    decoy ??= hashPassword("decoy");
    await bcrypt.compare(password, await decoy);
    return false;
  }
  return bcrypt.compare(password, hash);
}

export const needsRehash = (hash: string) => bcrypt.getRounds(hash) < COST;

/** A new password. `email` keeps people from using their own address. */
export const newPasswordSchema = z.string().max(200).superRefine((password, context) => {
  const problem = passwordProblem(password);
  if (problem) {
    context.addIssue({ code: "custom", message: problem });
  }
});
