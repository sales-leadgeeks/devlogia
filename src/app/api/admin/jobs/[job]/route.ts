import { z } from "zod";

import { conflict } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { JOB_NAMES, JOBS } from "@/lib/jobs";
import { runJob } from "@/lib/jobs/runner";

export const POST = route(
  { access: "system:manage", params: z.object({ job: z.enum(JOB_NAMES) }) },
  async ({ user, params: { job } }) => {
    const outcome = await runJob(job, JOBS[job]);
    if (outcome.status === "skipped") {
      throw conflict("This job is running right now");
    }
    await recordAuditLog({ userId: user.id, action: "job:run", targetId: job, meta: { status: outcome.status } });
    return { outcome };
  },
);
