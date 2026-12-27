import { z } from "zod";

import { badRequest } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { changeFrequency, findSubscriber, unsubscribe } from "@/lib/newsletter/subscribers";

const query = z.object({ token: z.string().max(1000) });
const rateLimit = { name: "unsubscribe", limit: 20, windowMs: 60_000 } as const;

async function mustFind(token: string) {
  const subscriber = await findSubscriber(token);
  if (!subscriber) {
    throw badRequest("This link is not valid");
  }
  return subscriber;
}

/** Also called by mail programs, for the "unsubscribe" button next to the sender (RFC 8058). */
export const POST = route({ access: "public", query, rateLimit }, async ({ query: { token } }) => {
  await unsubscribe((await mustFind(token)).id);
  return { ok: true };
});

export const PATCH = route(
  { access: "public", query, body: z.object({ frequency: z.enum(["EVERY_POST", "WEEKLY"]) }), rateLimit },
  async ({ query: { token }, body: { frequency } }) => {
    await changeFrequency((await mustFind(token)).id, frequency);
    return { ok: true };
  },
);
