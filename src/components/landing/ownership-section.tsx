import type { LandingContent } from "@/content/landing";

export function OwnershipSection({ content }: { readonly content: LandingContent }) {
  return (
    <section aria-labelledby="ownership" className="rounded-3xl bg-foreground px-6 py-12 text-background sm:px-12 sm:py-16">
      <h2 id="ownership" className="text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">
        {content.ownTitle}
      </h2>
      <ul className="mt-10 grid gap-10 md:grid-cols-3">
        {content.own.map(({ title, text }) => (
          <li key={title} className="space-y-2">
            <h3 className="text-lg font-semibold">{title}</h3>
            <p className="text-sm leading-6 text-background/80">{text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
