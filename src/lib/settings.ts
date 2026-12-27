import { z } from "zod";

import { prisma } from "@/lib/prisma";

/**
 * Settings that administrators change while the site runs. Each group is one row in `SiteSetting`.
 * Fields that are missing in the database, because they are new, get their default.
 */
const GROUPS = {
  comments: z.object({
    /** Turns new comments off everywhere. Existing ones stay visible. */
    isOpen: z.boolean().default(true),
    /**
     * What appears without a moderator: nothing, comments of people who had one approved before, or
     * everything that does not look like spam.
     */
    autoApprove: z.enum(["never", "returning", "always"]).default("never"),
    /** Days after publication until a post stops taking comments. Null never closes them. */
    closeAfterDays: z.number().int().min(1).max(3650).nullable().default(null),
    /** Sends the author of a post an email when a comment waits for a decision. */
    notifyAuthors: z.boolean().default(true),
  }),
  contact: z.object({
    /** Where messages from the contact form go. Without an address there is no form. */
    email: z.union([z.literal(""), z.email().max(191)]).default(""),
  }),
  newsletter: z.object({
    /** Sends every new post to the subscribers. When off, somebody starts it by hand. */
    announcePosts: z.boolean().default(true),
  }),
  ai: z.object({
    /** Turns the AI tools off for everybody, also when a provider is configured. */
    isEnabled: z.boolean().default(true),
    /** Tokens per person and month. Null sets no limit. Accounts can have their own. */
    monthlyTokens: z.number().int().min(0).max(1_000_000_000).nullable().default(500_000),
  }),
  /** After how many days something is deleted. */
  retention: z.object({
    /** Single visits. The numbers per day stay. */
    visitDays: z.number().int().min(2).max(3650).default(30),
    /** Sent emails and webhooks, unused links, and newsletter addresses that were not confirmed or ended. */
    messageDays: z.number().int().min(7).max(3650).default(30),
    /** The first words of texts that were sent to an AI provider. */
    aiDays: z.number().int().min(1).max(3650).default(90),
    /** The audit log. Null keeps it. */
    auditDays: z.number().int().min(30).max(3650).nullable().default(null),
  }),
} as const;

export type SettingsGroup = keyof typeof GROUPS;
export type Settings<G extends SettingsGroup> = z.infer<(typeof GROUPS)[G]>;

export const settingsSchema = <G extends SettingsGroup>(group: G): (typeof GROUPS)[G] => GROUPS[group];

export async function readSettings<G extends SettingsGroup>(group: G): Promise<Settings<G>> {
  const row = await prisma.siteSetting.findUnique({ where: { key: group } });
  const parsed = GROUPS[group].safeParse(row?.value ?? {});
  // A value this version cannot read must not take the site down.
  return (parsed.success ? parsed.data : GROUPS[group].parse({})) as Settings<G>;
}

export async function writeSettings<G extends SettingsGroup>(group: G, value: Settings<G>, userId: string) {
  await prisma.$transaction([
    prisma.siteSetting.upsert({ where: { key: group }, create: { key: group, value }, update: { value } }),
    prisma.auditLog.create({ data: { userId, action: "settings:update", targetId: group, meta: value } }),
  ]);
}
