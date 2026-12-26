import { z } from "zod";

/** Reporting window in days. Out-of-range or unreadable values fall back instead of failing. */
export const rangeDaysSchema = z.coerce
  .number()
  .int()
  .catch(30)
  .transform((days) => Math.min(Math.max(days, 7), 90));
