import { z } from "zod";

import { badRequest } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { stopReplyNotifications } from "@/lib/comments/service";
import { readSignedValue } from "@/lib/security/signed-link";

export const POST = route(
  {
    access: "public",
    body: z.object({ token: z.string().max(1000) }),
    rateLimit: { name: "unsubscribe", limit: 20, windowMs: 60_000 },
  },
  async ({ body: { token } }) => {
    const email = readSignedValue("comment-replies", token);
    if (!email) {
      throw badRequest("This link is not valid");
    }
    await stopReplyNotifications(email);
    return { success: true };
  },
);
