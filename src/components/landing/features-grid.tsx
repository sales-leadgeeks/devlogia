import type { LandingContent } from "@/content/landing";

export function FeaturesGrid({ content }: { readonly content: LandingContent }) {
  return (
    <section aria-labelledby="features-title" className="space-y-10">
      <div className="max-w-2xl space-y-4">
        <h2 id="features-title" className="text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">
          {content.featuresTitle}
        </h2>
        <p className="text-lg leading-8 text-muted-foreground">{content.featuresIntro}</p>
      </div>
      <ul className="grid gap-x-10 gap-y-9 sm:grid-cols-2 lg:grid-cols-4">
        {content.features.map(({ title, text }) => (
          <li key={title} className="space-y-2 border-t border-border pt-5">
            <h3 className="text-lg font-semibold tracking-[-0.02em]">{title}</h3>
            <p className="text-sm leading-6 text-muted-foreground">{text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
