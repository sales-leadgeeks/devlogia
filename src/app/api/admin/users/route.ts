import { z } from "zod";

import { route } from "@/lib/api/handler";
import { listUsers } from "@/lib/users/admin";
import { pageQuery } from "@/lib/validations/common";

const querySchema = z.object({ q: z.string().trim().max(200).optional(), ...pageQuery });

/** New accounts come from invites, see `/api/admin/invites`. */
export const GET = route({ access: "user:list", query: querySchema }, async ({ query: { q, ...page } }) =>
  listUsers({ search: q, ...page }),
);
