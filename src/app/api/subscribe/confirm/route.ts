import { z } from "zod";

import { badRequest } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { confirmSubscription } from "@/lib/newsletter/subscribers";

export const POST = route(
  {
    access: "public",
    body: z.object({ token: z.string().max(1000) }),
    rateLimit: { name: "subscribe-confirm", limit: 20, windowMs: 60_000 },
  },
  async ({ body: { token } }) => {
    if (!(await confirmSubscription(token))) {
      throw badRequest("This link no longer works. Subscribe again to get a new one.");
    }
    return { ok: true };
  },
);
