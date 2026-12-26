import type { Metadata } from "next";
import { FeaturedArticles } from "@/components/landing/featured-articles";
import { HeroSection } from "@/components/landing/hero-section";
import { SocialProof } from "@/components/landing/social-proof";
import { FeaturesGrid } from "@/components/landing/features-grid";
import { PersonalizationSection } from "@/components/landing/personalization-section";
import { IntegrationsSection } from "@/components/landing/integrations-section";
import { PricingSection } from "@/components/landing/pricing-section";
import { FAQSection } from "@/components/landing/faq-section";
import { FinalCTA } from "@/components/landing/final-cta";
import { listPosts } from "@/lib/blog/queries";
import { isBetaModuleEnabled } from "@/lib/feature-flags";
import { billingFrontendEnabled } from "@/lib/features";

export const revalidate = 300;

export const metadata: Metadata = {
  title: "Devlogia - Publish smarter. Grow faster.",
  description:
    "A modern CMS with AI writing, SEO, and analytics for creators and teams. MDX editor, personalized feeds, and marketplace extensions.",
  openGraph: {
    title: "Devlogia - Modern CMS with AI",
    description:
      "A modern CMS with AI writing, SEO, and analytics for creators and teams.",
    type: "website",
  },
};

export default async function LandingPage() {
  const showDeveloperDocs = isBetaModuleEnabled("devportal");
  const { posts } = await listPosts({}, 1, 3);

  return (
    <div className="space-y-24 pb-24">
      <HeroSection showDeveloperDocs={showDeveloperDocs} />
      <FeaturedArticles articles={posts} />
      <SocialProof />
      <div id="features" className="scroll-mt-24">
        <FeaturesGrid />
      </div>
      <PersonalizationSection />
      <IntegrationsSection showBilling={billingFrontendEnabled} />
      {billingFrontendEnabled ? (
        <div id="pricing" className="scroll-mt-24">
          <PricingSection />
        </div>
      ) : null}
      <FAQSection />
      <FinalCTA showDeveloperDocs={showDeveloperDocs} />
    </div>
  );
}
