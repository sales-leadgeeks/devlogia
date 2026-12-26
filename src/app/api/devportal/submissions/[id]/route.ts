import { forbidden, notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { getSubmission, updateSubmission } from "@/lib/devportal/submission-store";
import { idParams } from "@/lib/validations/common";
import { submissionUpdateSchema } from "@/lib/validations/submission";

export const PATCH = route(
  { access: "session", params: idParams, body: submissionUpdateSchema },
  ({ user, params: { id }, body }) => {
    const submission = getSubmission(id);
    if (!submission) {
      throw notFound("Submission not found");
    }
    if (submission.ownerId !== user.id) {
      throw forbidden("You cannot modify this submission");
    }
    // What was reviewed must be what is approved, so an edit starts the review again.
    return { submission: updateSubmission(id, { ...body, status: "in_review" }) };
  },
);
