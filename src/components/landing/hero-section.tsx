import Image from "next/image";
import Link from "next/link";

// Imported, so that a new picture gets a new address. Those in public/ stay in caches for a month.
import editor from "@/components/landing/images/editor.png";
import { Button } from "@/components/ui/button";
import type { LandingContent } from "@/content/landing";
import type { Translator } from "@/i18n/translate";

type HeroSectionProps = { readonly t: Translator; readonly content: LandingContent; readonly hasDocs: boolean };

export function HeroSection({ t, content, hasDocs }: HeroSectionProps) {
  return (
    <section className="space-y-12 pt-4 sm:pt-10">
      <div className="mx-auto max-w-4xl space-y-7 text-center">
        <h1 className="text-balance text-4xl font-semibold leading-[1.05] tracking-[-0.04em] sm:text-6xl">{content.title}</h1>
        <p className="mx-auto max-w-2xl text-pretty text-lg leading-8 text-muted-foreground">{content.intro}</p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button asChild size="lg">
            <Link href={t.href("/blog")}>{content.read}</Link>
          </Button>
          <Button asChild variant="outline" size="lg">
            <Link href="/admin/login">{content.signIn}</Link>
          </Button>
          {hasDocs ? (
            <Button asChild variant="ghost" size="lg">
              <Link href="/developers">{content.docs}</Link>
            </Button>
          ) : null}
        </div>
      </div>
      <Image
        src={editor}
        alt={content.editorAlt}
        sizes="(min-width: 1280px) 72rem, 92vw"
        priority
        className="mx-auto w-full max-w-6xl rounded-2xl border border-border shadow-2xl shadow-foreground/10"
      />
    </section>
  );
}
