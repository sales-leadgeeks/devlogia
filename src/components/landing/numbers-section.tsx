import Image from "next/image";

import analytics from "@/components/landing/images/analytics.png";
import type { LandingContent } from "@/content/landing";

export function NumbersSection({ content }: { readonly content: LandingContent }) {
  return (
    <section aria-labelledby="numbers" className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:items-center lg:gap-16">
      <div className="space-y-4">
        <h2 id="numbers" className="text-balance text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">
          {content.numbersTitle}
        </h2>
        <p className="text-lg leading-8 text-muted-foreground">{content.numbersText}</p>
      </div>
      <Image
        src={analytics}
        alt={content.numbersAlt}
        sizes="(min-width: 1280px) 46rem, 92vw"
        className="w-full rounded-2xl border border-border shadow-xl shadow-foreground/5"
      />
    </section>
  );
}
