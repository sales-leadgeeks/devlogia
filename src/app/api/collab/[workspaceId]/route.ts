import { z } from "zod";

import { HttpError } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { createCollaborationResponse } from "@/lib/collaboration/socket";
import { idSchema } from "@/lib/validations/common";

export const GET = route(
  { access: "workspace:collaborate", params: z.object({ workspaceId: idSchema }) },
  ({ request, user, params: { workspaceId } }) => {
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      throw new HttpError(426, "invalid_request", "Expected WebSocket");
    }
    return createCollaborationResponse({ workspaceId, userId: user.id });
  },
);
