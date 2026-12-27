import { route } from "@/lib/api/handler";
import { reviewSubmission } from "@/lib/devportal/submissions";
import { idParams } from "@/lib/validations/common";
import { submissionReviewSchema } from "@/lib/validations/submission";

/** Approves a plugin, which puts it into the catalogue, or sends it back. */
export const POST = route(
  { access: "submission:review", params: idParams, body: submissionReviewSchema },
  async ({ user, params: { id }, body }) => ({ submission: await reviewSubmission(user.id, id, body) }),
);
