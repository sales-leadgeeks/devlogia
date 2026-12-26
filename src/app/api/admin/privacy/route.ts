import { z } from "zod";

import { route } from "@/lib/api/handler";
import { getPrivacyPreferences, updatePrivacyPreferences } from "@/lib/personalization/privacy";

const preferencesSchema = z.object({
  personalizationOptOut: z.boolean().optional(),
  analyticsOptOut: z.boolean().optional(),
});

export const GET = route({ access: "privacy:manage" }, ({ user }) => getPrivacyPreferences(user.id));

export const POST = route({ access: "privacy:manage", body: preferencesSchema }, ({ user, body }) =>
  updatePrivacyPreferences(user.id, body),
);
