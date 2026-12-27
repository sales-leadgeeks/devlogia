import { z } from "zod";

import { RANGES, type Range } from "@/lib/statistics/report";

/** A number of days. Anything else shows the last month. */
export const rangeSchema = z.coerce
  .number()
  .refine((days): days is Range => (RANGES as readonly number[]).includes(days))
  .catch(30);
