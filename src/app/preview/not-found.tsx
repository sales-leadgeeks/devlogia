import { PublicNotFound } from "@/components/feedback/PublicNotFound";
import { translatorFor } from "@/i18n/translators";

/** Preview links stop working after a while. */
export default function PreviewNotFound() {
  return <PublicNotFound t={translatorFor("en")} />;
}
