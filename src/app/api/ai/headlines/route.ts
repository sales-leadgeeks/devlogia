import { z } from "zod";

import { authorizeAIPost, requireAI, runAITask } from "@/lib/ai/task";
import { route } from "@/lib/api/handler";
import { prisma } from "@/lib/prisma";
import { aiSummarySchema, aiTagsSchema, aiTitleSchema } from "@/lib/validations/ai";
import { idSchema } from "@/lib/validations/common";

const bodySchema = z.object({
  postId: idSchema,
  baseTitle: aiTitleSchema,
  summary: aiSummarySchema,
  tags: aiTagsSchema,
  count: z.number().int().min(2).max(8).default(5),
});

const variantKey = (index: number) => String.fromCharCode("A".charCodeAt(0) + index);

export const POST = route(
  { access: "ai:use", apiKeyScope: "ai:use", precondition: requireAI, body: bodySchema },
  async ({ user, body }) => {
    await authorizeAIPost(user, body.postId);
    const { result, headers } = await runAITask({
      user,
      postId: body.postId,
      task: "headlines",
      prompt: `${body.baseTitle}\n${body.summary ?? ""}`,
      run: (provider) => provider.generateHeadlines(body),
      output: ({ variants }) => variants.join("\n"),
    });

    const variants = result.variants.slice(0, body.count);
    await prisma.$transaction([
      prisma.headlineVariant.deleteMany({ where: { postId: body.postId } }),
      prisma.headlineVariant.createMany({
        data: variants.map((title, index) => ({ postId: body.postId, title, abKey: variantKey(index) })),
      }),
    ]);

    return Response.json({ variants }, { headers });
  },
);
