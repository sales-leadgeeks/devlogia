import { z } from "zod";

import { getInsightsSummary } from "@/lib/analytics/insights";
import { route } from "@/lib/api/handler";
import { rangeDaysSchema } from "@/lib/validations/insights";

export const GET = route({ access: "insights:view", query: z.object({ range: rangeDaysSchema }) }, ({ query }) =>
  getInsightsSummary(query.range),
);
