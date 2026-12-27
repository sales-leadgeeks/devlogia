import { z } from "zod";

import { newPasswordSchema } from "@/lib/account/password";

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address").max(191));
/** The password somebody already has. Its rules are those of the day it was set. */
export const currentPasswordSchema = z.string().min(1, "Enter your password").max(200);
export const codeSchema = z.string().trim().min(6, "Enter the code").max(40);
const linkSecret = z.string().min(20).max(100);

const optionalText = (schema: z.ZodType<string, string>) => z.union([z.literal(""), schema]).nullable();
/** Uploads have a path on this site; everything else needs a full address. */
const imageUrl = z.string().max(512).refine((value) => /^(https:\/\/|\/uploads\/)\S+$/.test(value), "Enter an https address");

/** Empty text removes a value. Fields that are not sent stay as they are. */
export const profileSchema = z
  .object({
    name: z.string().trim().max(120),
    slug: optionalText(
      z
        .string()
        .trim()
        .min(3, "Use at least 3 characters")
        .max(60)
        .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens"),
    ),
    bio: optionalText(z.string().trim().max(500)),
    avatarUrl: optionalText(imageUrl),
    websiteUrl: optionalText(z.url({ protocol: /^https?$/, error: "Enter a full address that starts with https://" }).max(512)),
  })
  .partial();
export const deleteAccountSchema = z.object({ password: currentPasswordSchema, code: codeSchema.optional() });
export const changePasswordSchema = z.object({ currentPassword: currentPasswordSchema, password: newPasswordSchema });
export const changeEmailSchema = z.object({ email: emailSchema, password: currentPasswordSchema });
export const resetRequestSchema = z.object({ email: emailSchema });
export const resetConfirmSchema = z.object({ token: linkSecret, password: newPasswordSchema });
export const emailConfirmSchema = z.object({ token: linkSecret });
export const acceptInviteSchema = z.object({
  token: linkSecret,
  password: newPasswordSchema,
  name: z.string().trim().max(120).optional(),
});
export const inviteSchema = z.object({
  email: emailSchema,
  role: z.enum(["tenantAdmin", "admin", "editor", "writer", "viewer"]),
});

const TEN_MINUTES = 10 * 60_000;
/** For routes that check a password or a code of somebody who is signed in. */
export const confirmationLimit = { name: "account-confirm", limit: 10, windowMs: TEN_MINUTES, by: "user" } as const;
/** For public account routes, which send email or test link secrets. */
export const publicAccountLimit = (name: string, limit = 10) => ({ name, limit, windowMs: TEN_MINUTES, by: "ip" }) as const;
