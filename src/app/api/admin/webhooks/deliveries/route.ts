import { WebhookDeliveryStatus } from "@prisma/client";
import { z } from "zod";

import { listDeliveries } from "@/lib/admin/webhooks";
import { route } from "@/lib/api/handler";
import { pageQuery } from "@/lib/validations/common";

const querySchema = z.object({ ...pageQuery, status: z.enum(WebhookDeliveryStatus).optional() });

export const GET = route({ access: "webhook:view", query: querySchema }, ({ query }) => listDeliveries(query));
