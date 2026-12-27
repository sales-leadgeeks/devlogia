import { z } from "zod";

import { route } from "@/lib/api/handler";
import { listOrders, orderRows, revenueTotals } from "@/lib/billing/revenue";
import { csvResponse } from "@/lib/csv";
import { idSchema, pageQuery } from "@/lib/validations/common";

const dateSchema = z.union([z.iso.date(), z.iso.datetime()]).transform((value) => new Date(value));

const querySchema = z.object({
  tenantId: idSchema.optional(),
  format: z.enum(["json", "csv"]).default("json"),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
  ...pageQuery,
});

/** Sales per currency, and the orders behind them. */
export const GET = route({ access: "billing:view", query: querySchema }, async ({ query: { format, cursor, limit, ...filter } }) => {
  if (format === "csv") {
    return csvResponse("sales.csv", orderRows(filter));
  }
  const [totals, page] = await Promise.all([revenueTotals(filter), listOrders(filter, { cursor, limit })]);
  return { totals, ...page };
});
