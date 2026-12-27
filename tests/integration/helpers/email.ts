import type { RenderedEmail } from "@/lib/email/message";
import { decrypt } from "@/lib/security/encryption";

import { prisma } from "./fixtures";

/** Emails queued for an address, oldest first, with their decrypted content. */
export async function emailsTo(recipient: string) {
  const rows = await prisma.emailMessage.findMany({ where: { recipient }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    status: row.status,
    ...(row.content ? (JSON.parse(decrypt("email", row.content)) as RenderedEmail) : { subject: "", text: "", html: "" }),
  }));
}

/** The secret in the last link that was sent. */
export async function lastLinkSecret(recipient: string) {
  const emails = await emailsTo(recipient);
  return /[?&]token=([\w.-]+)/.exec(emails.at(-1)?.text ?? "")?.[1] ?? "";
}
