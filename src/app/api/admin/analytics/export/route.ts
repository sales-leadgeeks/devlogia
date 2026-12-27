import { z } from "zod";

import { route } from "@/lib/api/handler";
import { csvResponse } from "@/lib/csv";
import { exportRows } from "@/lib/statistics/report";
import { rangeSchema } from "@/lib/validations/statistics";

const querySchema = z.object({ days: rangeSchema, kind: z.enum(["days", "pages", "referrers"]).default("pages") });

export const GET = route({ access: "analytics:view", query: querySchema }, async ({ query: { days, kind } }) =>
  csvResponse(`${kind}-last-${days}-days.csv`, exportRows(kind, days)),
);
