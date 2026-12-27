import { ApiDocsContent, ApiDocsNavigation, ApiHero } from "@/components/api/api-docs-content";
import { buildAlternates, buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "API documentation",
  description: "The public REST API of this site, with schemas and examples.",
  alternates: buildAlternates("/api-docs", "en", ["en"]),
});

export default function ApiDocsPage() {
  return (
    <>
      <ApiHero />
      <div className="mt-12 grid gap-10 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <ApiDocsNavigation />
        <ApiDocsContent />
      </div>
    </>
  );
}
