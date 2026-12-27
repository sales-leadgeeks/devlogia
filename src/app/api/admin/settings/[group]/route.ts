import { z } from "zod";

import { route } from "@/lib/api/handler";
import { readSettings, settingsSchema, writeSettings, type SettingsGroup } from "@/lib/settings";

const paramsSchema = z.object({ group: z.enum(["comments", "contact", "newsletter", "ai", "retention"] satisfies SettingsGroup[]) });

export const GET = route({ access: "settings:manage", params: paramsSchema }, async ({ params: { group } }) => ({
  settings: await readSettings(group),
}));

export const PUT = route(
  { access: "settings:manage", params: paramsSchema, body: z.unknown() },
  async ({ user, params: { group }, body }) => {
    const settings = settingsSchema(group).parse(body);
    await writeSettings(group, settings, user.id);
    return { settings };
  },
);
