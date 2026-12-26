import { PublicNotFound } from "@/components/feedback/PublicNotFound";
import { getTranslator } from "@/i18n/server";

export default async function NotFound() {
  return <PublicNotFound t={await getTranslator()} />;
}
