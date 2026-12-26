import { notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { getSubmission, updateSubmission } from "@/lib/devportal/submission-store";
import { idParams } from "@/lib/validations/common";
import { submissionReviewSchema } from "@/lib/validations/submission";

export const PATCH = route(
  { access: "submission:review", params: idParams, body: submissionReviewSchema },
  async ({ user, params: { id }, body: { checklist, ...review } }) => {
    if (!getSubmission(id)) {
      throw notFound("Submission not found");
    }
    const submission = updateSubmission(id, { ...review, reviewChecklist: checklist, reviewerId: user.id });
    await recordAuditLog({
      userId: user.id,
      action: "submission:review",
      targetId: id,
      meta: { status: review.status },
    });
    return { submission };
  },
);
