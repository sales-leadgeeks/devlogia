import { z } from "zod";

import { LOCALES } from "@/i18n/config";
import { route } from "@/lib/api/handler";
import { applyContentEffects } from "@/lib/cms/effects";
import { TRANSLATION_ACTIONS } from "@/lib/cms/translation-workflow";
import { deleteTranslation, loadTranslation, saveTranslation } from "@/lib/cms/translations";
import { idParams, MAX_CONTENT_BODY_BYTES } from "@/lib/validations/common";
import { translationContentSchema } from "@/lib/validations/post";

const params = idParams.extend({ locale: z.enum(LOCALES) });

const bodySchema = z.object({
  ...translationContentSchema.shape,
  sourceHash: z.string().length(43),
  expectedUpdatedAt: z.iso
    .datetime()
    .transform((value) => new Date(value))
    .nullable(),
  action: z.enum(TRANSLATION_ACTIONS).optional(),
  override: z.boolean().optional(),
});

export const GET = route({ access: "session", params }, ({ user, params: { id, locale } }) => loadTranslation(user, id, locale));

export const PUT = route(
  { access: "session", params, body: bodySchema, maxBodyBytes: MAX_CONTENT_BODY_BYTES },
  async ({ user, params: { id, locale }, body: { sourceHash, expectedUpdatedAt, action, override, ...content } }) => {
    const { row, effects } = await saveTranslation({
      actor: user,
      postId: id,
      locale,
      content,
      sourceHash,
      expectedUpdatedAt,
      action,
      override,
    });
    applyContentEffects(effects);
    return { translation: row };
  },
);

export const DELETE = route({ access: "session", params }, async ({ user, params: { id, locale } }) => {
  applyContentEffects(await deleteTranslation(user, id, locale));
  return { success: true };
});
