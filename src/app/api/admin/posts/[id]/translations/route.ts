import { route } from "@/lib/api/handler";
import { listTranslations } from "@/lib/cms/translations";
import { idParams } from "@/lib/validations/common";

export const GET = route({ access: "session", params: idParams }, async ({ user, params: { id } }) => ({
  translations: await listTranslations(user, id),
}));
