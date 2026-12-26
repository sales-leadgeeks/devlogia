import type { Metadata } from "next";
import { connection } from "next/server";

import { ListHeader } from "@/components/blog/list-header";
import { ContactForm } from "@/components/site/ContactForm";
import { getTranslator } from "@/i18n/server";
import { contactAddress } from "@/lib/contact";
import { buildAlternates, buildMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslator();
  return buildMetadata({
    title: t("contact.title"),
    description: t("contact.description"),
    alternates: buildAlternates("/contact", t.locale),
  });
}

export default async function ContactPage() {
  // The address and the email settings can change at any time.
  await connection();
  const t = await getTranslator();
  const isOpen = (await contactAddress()) !== null;

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <ListHeader eyebrow={t("footer.site")} title={t("contact.title")}>
        {t(isOpen ? "contact.intro" : "contact.off")}
      </ListHeader>
      {isOpen ? <ContactForm /> : null}
    </div>
  );
}
