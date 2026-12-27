import { PublicNotFound } from "@/components/feedback/PublicNotFound";
import { translatorFor } from "@/i18n/translators";
import { buildMetadata } from "@/lib/seo";

const t = translatorFor("en");

export const metadata = buildMetadata({ title: t("notFound.title") });

/** Preview links stop working after a while. */
export default function PreviewNotFound() {
  return <PublicNotFound t={t} />;
}
