import { z } from "zod";

import { route } from "@/lib/api/handler";
import { siteReport } from "@/lib/statistics/report";
import { rangeSchema } from "@/lib/validations/statistics";

export const GET = route(
  { access: "analytics:view", apiKeyScope: "analytics:read", query: z.object({ days: rangeSchema }) },
  ({ query: { days } }) => siteReport(days),
);
