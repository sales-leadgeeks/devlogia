import { z } from "zod";

import { route } from "@/lib/api/handler";
import { markdownToReportBuffer } from "@/lib/pdf";
import { AI_MAX_BODY_BYTES, aiContentSchema } from "@/lib/validations/ai";

const bodySchema = z.object({ content: aiContentSchema.min(5), format: z.enum(["md", "pdf"]).default("md") });

export const POST = route(
  { access: "ai:use", body: bodySchema, maxBodyBytes: AI_MAX_BODY_BYTES, requiresDatabase: false },
  ({ body: { content, format } }) => {
    const { buffer, contentType } = markdownToReportBuffer(content, format === "pdf" ? "pdf" : "markdown");
    return new Response(buffer, {
      headers: { "Content-Type": contentType, "Content-Disposition": `attachment; filename="ai-export.${format}"` },
    });
  },
);
