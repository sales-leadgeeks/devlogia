import { z } from "zod";

import { route } from "@/lib/api/handler";
import { buildRevenueReport, getRevenueSummary } from "@/lib/billing/revenue";
import { idSchema } from "@/lib/validations/common";

const dateSchema = z.union([z.iso.date(), z.iso.datetime()]).transform((value) => new Date(value));

const querySchema = z.object({
  tenantId: idSchema.optional(),
  format: z.enum(["json", "csv", "pdf"]).default("json"),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
});

export const GET = route({ access: "billing:view", query: querySchema }, async ({ query: { format, ...filters } }) => {
  const summary = await getRevenueSummary(filters);
  if (format === "json") {
    return { summary };
  }

  const report = buildRevenueReport(summary, format);
  return new Response(report.buffer, {
    headers: {
      "Content-Type": report.contentType,
      "Content-Disposition": `attachment; filename="devlogia-revenue.${format}"`,
    },
  });
});
