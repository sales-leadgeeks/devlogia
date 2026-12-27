import { PublicNotFound } from "@/components/feedback/PublicNotFound";
import { getTranslator } from "@/i18n/server";
import { buildMetadata } from "@/lib/seo";

/** For pages that find out while they look for their title. */
export const generateMetadata = async () => buildMetadata({ title: (await getTranslator())("notFound.title") });

export default async function NotFound() {
  return <PublicNotFound t={await getTranslator()} />;
}
