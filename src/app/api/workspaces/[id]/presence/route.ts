import { route } from "@/lib/api/handler";
import { idParams } from "@/lib/validations/common";
import { presentMembers } from "@/lib/workspaces";

/** Members who are writing or looking at the workspace right now. Pages ask every 15 seconds. */
export const GET = route({ access: "workspace:view", params: idParams }, async ({ user, params: { id } }) => ({ present: await presentMembers(user, id) }));
