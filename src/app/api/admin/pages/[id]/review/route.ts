import { route } from "@/lib/api/handler";
import { applyContentEffects } from "@/lib/cms/effects";
import { describeAction } from "@/lib/cms/lifecycle";
import { withDerivedPublished } from "@/lib/cms/page-status";
import { pages } from "@/lib/cms/pages";
import { idParams } from "@/lib/validations/common";
import { reviewSchema } from "@/lib/validations/post";

/** Moves a page through the editorial workflow without touching its content. */
export const POST = route(
  { access: "page:submit_review", params: idParams, body: reviewSchema },
  async ({ user, params: { id }, body: { publishedAt, ...body } }) => {
    const { row, effects } = await pages.transition({ id, actor: user, publishAt: publishedAt, ...body });
    applyContentEffects(effects);

    return { page: withDerivedPublished(row), message: describeAction("page", body.action) };
  },
);
