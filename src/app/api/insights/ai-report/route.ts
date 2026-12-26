import { z } from "zod";

import { getInsightsSummary } from "@/lib/analytics/insights";
import { generateInsightsReport } from "@/lib/analytics/report";
import { route } from "@/lib/api/handler";
import { markdownToReportBuffer } from "@/lib/pdf";
import { rangeDaysSchema } from "@/lib/validations/insights";

// Reports can call the AI provider, so they are limited per user.
const rateLimit = { name: "insights-report", limit: 10, windowMs: 60_000, by: "user" } as const;

export const POST = route(
  { access: "insights:view", rateLimit, body: z.object({ range: rangeDaysSchema }) },
  async ({ body: { range } }) => {
    const summary = await getInsightsSummary(range);
    const report = await generateInsightsReport(summary, { timeframe: `${range}-day` });
    return { report, summary, generatedAt: new Date().toISOString() };
  },
);

export const GET = route(
  {
    access: "insights:view",
    rateLimit,
    query: z.object({ range: rangeDaysSchema, format: z.enum(["markdown", "pdf"]).catch("markdown") }),
  },
  async ({ query: { range, format } }) => {
    const summary = await getInsightsSummary(range);
    const markdown = await generateInsightsReport(summary, { timeframe: `${range}-day` });
    const { buffer, contentType } = markdownToReportBuffer(markdown, format);
    const extension = format === "pdf" ? "pdf" : "md";

    return new Response(buffer, {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="devlogia-insights-${summary.range.end}.${extension}"`,
      },
    });
  },
);
