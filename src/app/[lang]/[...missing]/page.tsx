import { notFound } from "next/navigation";

import { getTranslator } from "@/i18n/server";
import { buildMetadata } from "@/lib/seo";

export const generateMetadata = async () => buildMetadata({ title: (await getTranslator())("notFound.title") });

/** Addresses that no other route matches, so that they get the page in the right language. */
export default function MissingPage() {
  notFound();
}
