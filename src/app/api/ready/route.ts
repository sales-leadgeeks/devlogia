import { route } from "@/lib/api/handler";
import { logger } from "@/lib/logger";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { readSchemaState } from "@/lib/version";

/** A load balancer does not wait for a database that hangs. */
const noAnswer = () => new Promise<never>((_, reject) => setTimeout(() => reject(new Error("No answer within 3 seconds")), 3_000));

type Reason = "maintenance" | "database" | "schema";

async function findReason(): Promise<Reason | null> {
  if (process.env.MAINTENANCE_MODE === "true") {
    return "maintenance";
  }
  if (!isDatabaseEnabled) {
    return null;
  }
  try {
    await Promise.race([prisma.$queryRaw`SELECT 1`, noAnswer()]);
  } catch (error) {
    logger.error({ err: error }, "Not ready: the database does not answer");
    return "database";
  }
  // Only what this build needs. While a newer release migrates, the running one stays ready.
  return (await readSchemaState()).isCurrent === false ? "schema" : null;
}

/** Whether this process should get visitors, for load balancers and deployments. */
export const GET = route({ access: "public", requiresDatabase: false }, async () => {
  const reason = await findReason();
  return Response.json(reason ? { status: "not_ready", reason } : { status: "ok" }, { status: reason ? 503 : 200 });
});
