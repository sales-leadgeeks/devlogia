import { z } from "zod";

import { forbidden } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { createSubmission, listSubmissions } from "@/lib/devportal/submission-store";
import { can } from "@/lib/rbac";
import { submissionSchema } from "@/lib/validations/submission";

export const GET = route(
  { access: "session", query: z.object({ scope: z.enum(["own", "all"]).default("own") }) },
  ({ user, query }) => {
    if (query.scope === "all" && !can(user, "submission:review")) {
      throw forbidden();
    }
    return { submissions: listSubmissions(query.scope === "all" ? undefined : user.id) };
  },
);

export const POST = route(
  {
    access: "session",
    body: submissionSchema,
    rateLimit: { name: "submissions", limit: 10, windowMs: 60_000, by: "user" },
  },
  ({ user, body }) => Response.json({ submission: createSubmission(user.id, body) }, { status: 201 }),
);
