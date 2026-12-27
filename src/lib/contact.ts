import { isEmailEnabled } from "@/lib/email";
import { isDatabaseEnabled } from "@/lib/prisma";
import { readSettings } from "@/lib/settings";

/** Where messages of visitors go. Null when nobody set an address or the site cannot send email. */
export async function contactAddress() {
  return isDatabaseEnabled && isEmailEnabled() ? (await readSettings("contact")).email || null : null;
}
