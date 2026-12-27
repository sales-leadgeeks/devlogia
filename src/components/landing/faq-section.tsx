import type { LandingContent } from "@/content/landing";

export function FAQSection({ content }: { readonly content: LandingContent }) {
  return (
    <section aria-labelledby="faq" className="grid gap-8 lg:grid-cols-[0.6fr_1.4fr] lg:gap-16">
      <h2 id="faq" className="text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">
        {content.faqTitle}
      </h2>
      <div className="divide-y divide-border border-y border-border">
        {content.faq.map(({ title, text }) => (
          <details key={title} className="group py-5">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-lg font-medium [&::-webkit-details-marker]:hidden">
              {title}
              <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0 fill-none stroke-current transition-transform group-open:rotate-180" strokeWidth="1.5">
                <path d="M3 6l5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </summary>
            <p className="mt-3 max-w-3xl leading-7 text-muted-foreground">{text}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
