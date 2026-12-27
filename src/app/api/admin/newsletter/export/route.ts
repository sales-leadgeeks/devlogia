import { route } from "@/lib/api/handler";
import { listSubscribers } from "@/lib/admin/newsletter";
import { recordAuditLog } from "@/lib/audit";
import { csvResponse } from "@/lib/csv";

const PAGE_SIZE = 500;

async function* readLines() {
  yield ["email", "status", "frequency", "locale", "subscribed", "confirmed", "unsubscribed"];
  let cursor: string | null = null;
  do {
    const page: Awaited<ReturnType<typeof listSubscribers>> = await listSubscribers({ cursor, limit: PAGE_SIZE });
    for (const { email, status, frequency, locale, createdAt, confirmedAt, unsubscribedAt } of page.subscribers) {
      yield [email, status, frequency, locale, createdAt, confirmedAt, unsubscribedAt];
    }
    cursor = page.nextCursor;
  } while (cursor);
}

export const GET = route({ access: "newsletter:manage" }, async ({ user }) => {
  await recordAuditLog({ userId: user.id, action: "newsletter:export" });
  return csvResponse("subscribers.csv", readLines());
});
