import { z } from "zod";

import { forbidden } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { createSubmission, listSubmissions } from "@/lib/devportal/submissions";
import { can } from "@/lib/rbac";
import { pageQuery } from "@/lib/validations/common";
import { submissionSchema } from "@/lib/validations/submission";

export const GET = route(
  { access: "session", query: z.object({ scope: z.enum(["own", "all"]).default("own"), ...pageQuery }) },
  async ({ user, query: { scope, ...page } }) => {
    if (scope === "all" && !can(user, "submission:review")) {
      throw forbidden();
    }
    return listSubmissions({ ...page, ownerId: scope === "all" ? undefined : user.id });
  },
);

export const POST = route(
  { access: "session", body: submissionSchema, rateLimit: { name: "submissions", limit: 10, windowMs: 60_000, by: "user" } },
  async ({ user, body }) => Response.json({ submission: await createSubmission(user.id, body) }, { status: 201 }),
);
