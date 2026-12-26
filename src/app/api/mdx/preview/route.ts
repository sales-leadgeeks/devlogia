import { z } from "zod";

import { route } from "@/lib/api/handler";
import { unprocessable } from "@/lib/api/errors";
import { renderMdx } from "@/lib/mdx";
import { MAX_CONTENT_BODY_BYTES } from "@/lib/validations/common";

export const POST = route(
  {
    access: "post:create",
    body: z.object({ content: z.string() }),
    maxBodyBytes: MAX_CONTENT_BODY_BYTES,
    requiresDatabase: false,
  },
  async ({ body }) => {
    try {
      const element = await renderMdx(body.content);
      const { renderToStaticMarkup } = await import("react-dom/server");
      return { html: renderToStaticMarkup(element) };
    } catch (error) {
      // The author needs the parser message to fix the document.
      const detail = error instanceof Error ? error.message.replace(/\s+/g, " ").slice(0, 500) : "Invalid MDX syntax";
      throw unprocessable("Unable to render MDX", { details: { detail }, cause: error });
    }
  },
);
