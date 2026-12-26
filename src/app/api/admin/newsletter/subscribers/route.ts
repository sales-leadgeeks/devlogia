import { SubscriberStatus } from "@prisma/client";
import { z } from "zod";

import { listSubscribers } from "@/lib/admin/newsletter";
import { route } from "@/lib/api/handler";
import { pageQuery } from "@/lib/validations/common";

const querySchema = z.object({
  status: z.enum(SubscriberStatus).optional(),
  q: z.string().trim().max(200).optional(),
  ...pageQuery,
});

export const GET = route({ access: "newsletter:view", query: querySchema }, async ({ query: { q, ...query } }) =>
  listSubscribers({ ...query, search: q }),
);
