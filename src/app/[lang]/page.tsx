import type { Metadata } from "next";

import { FAQSection } from "@/components/landing/faq-section";
import { FeaturedArticles } from "@/components/landing/featured-articles";
import { FeaturesGrid } from "@/components/landing/features-grid";
import { FinalCTA } from "@/components/landing/final-cta";
import { HeroSection } from "@/components/landing/hero-section";
import { NumbersSection } from "@/components/landing/numbers-section";
import { OwnershipSection } from "@/components/landing/ownership-section";
import { landingContent } from "@/content/landing";
import { getLocale, getTranslator } from "@/i18n/server";
import { listPosts } from "@/lib/blog/queries";
import { isBetaModuleEnabled } from "@/lib/feature-flags";
import { buildAlternates, buildMetadata } from "@/lib/seo";

export const revalidate = 300;

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const { metaTitle, metaDescription } = landingContent(locale);
  return buildMetadata({
    title: { absolute: metaTitle },
    description: metaDescription,
    alternates: buildAlternates("/", locale),
  });
}

export default async function LandingPage() {
  const t = await getTranslator();
  const content = landingContent(t.locale);
  const { posts } = await listPosts({}, 1, t.locale, 3);

  return (
    <div className="space-y-24 pb-16 sm:space-y-32">
      <HeroSection t={t} content={content} hasDocs={isBetaModuleEnabled("devportal")} />
      <FeaturedArticles t={t} content={content} posts={posts} />
      <div id="features" className="scroll-mt-28">
        <FeaturesGrid content={content} />
      </div>
      <NumbersSection content={content} />
      <OwnershipSection content={content} />
      <FAQSection content={content} />
      <FinalCTA t={t} content={content} />
    </div>
  );
}
