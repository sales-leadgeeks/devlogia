import Link from "next/link";

import { Button } from "@/components/ui/button";
import type { LandingContent } from "@/content/landing";
import type { Translator } from "@/i18n/translate";

export function FinalCTA({ t, content }: { readonly t: Translator; readonly content: LandingContent }) {
  return (
    <section aria-labelledby="next" className="space-y-6 text-center">
      <h2 id="next" className="text-3xl font-semibold tracking-[-0.03em] sm:text-4xl">
        {content.endTitle}
      </h2>
      <p className="mx-auto max-w-xl text-lg leading-8 text-muted-foreground">{content.endText}</p>
      <Button asChild size="lg">
        <Link href={t.href("/blog")}>{content.read}</Link>
      </Button>
    </section>
  );
}
