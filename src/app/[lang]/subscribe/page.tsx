import type { Metadata } from "next";
import { connection } from "next/server";

import { NewsletterForm } from "@/components/newsletter-form";
import { getTranslator } from "@/i18n/server";
import { isEmailEnabled } from "@/lib/email/transport";
import { buildAlternates, buildMetadata } from "@/lib/seo";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslator();
  return buildMetadata({
    title: t("newsletter.title"),
    description: t("newsletter.description"),
    alternates: buildAlternates("/subscribe", t.locale),
  });
}

export default async function SubscribePage() {
  // Whether email works is known at run time, not when the image was built.
  await connection();
  const t = await getTranslator();

  return (
    <section className="mx-auto max-w-6xl overflow-hidden rounded-[2rem] bg-foreground text-background shadow-2xl shadow-foreground/15">
      <div className="grid gap-10 p-7 sm:p-12 lg:grid-cols-[1.1fr_0.9fr] lg:p-16">
        <div className="space-y-6">
          <h1 className="text-balance text-4xl font-semibold leading-[1.04] tracking-[-0.04em] sm:text-6xl">
            {t("newsletter.headline")}
          </h1>
          <ul className="space-y-3 text-base leading-7 text-background/80">
            <li>{t("newsletter.point1")}</li>
            <li>{t("newsletter.point2")}</li>
            <li>{t("newsletter.point3")}</li>
          </ul>
        </div>
        <div className="rounded-2xl bg-background p-6 text-foreground shadow-xl sm:p-8">
          {isEmailEnabled() ? (
            <NewsletterForm />
          ) : (
            <div className="space-y-3 text-sm leading-6">
              <p className="text-lg font-semibold">{t("newsletter.off")}</p>
              <p>
                {t("newsletter.offHint")}{" "}
                <a href={t.href("/rss.xml")} className="font-medium text-primary underline underline-offset-4">
                  {t("footer.rss")}
                </a>
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
