import { route } from "@/lib/api/handler";
import { exportUserInsights } from "@/lib/personalization/privacy";

export const GET = route({ access: "privacy:manage" }, async ({ user }) => (await exportUserInsights(user.id)) ?? {});
