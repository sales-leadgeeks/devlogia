import { route } from "@/lib/api/handler";
import { cancelAllAnnouncements } from "@/lib/newsletter/announce";

/** Stops everything that has not been sent yet. */
export const DELETE = route({ access: "newsletter:manage" }, async ({ user }) => ({ stopped: await cancelAllAnnouncements(user) }));
