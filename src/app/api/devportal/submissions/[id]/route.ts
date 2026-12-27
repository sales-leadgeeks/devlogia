import { route } from "@/lib/api/handler";
import { updateSubmission } from "@/lib/devportal/submissions";
import { idParams } from "@/lib/validations/common";
import { submissionUpdateSchema } from "@/lib/validations/submission";

export const PATCH = route({ access: "session", params: idParams, body: submissionUpdateSchema }, async ({ user, params: { id }, body }) => ({
  submission: await updateSubmission(user.id, id, body),
}));
