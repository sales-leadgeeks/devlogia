import type { Metadata } from "next";
import { connection } from "next/server";

import { NewsletterForm } from "@/components/newsletter-form";
import { isEmailEnabled } from "@/lib/email/transport";
import { buildMetadata, siteConfig } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({
  title: "Newsletter",
  description: "New articles by email, as they appear or once a week.",
  alternates: { canonical: `${siteConfig.url}/subscribe` },
});

export default async function SubscribePage() {
  // Whether email works is known at run time, not when the image was built.
  await connection();

  return (
    <section className="mx-auto max-w-6xl overflow-hidden rounded-[2rem] bg-foreground text-background shadow-2xl shadow-foreground/15">
      <div className="grid gap-10 p-7 sm:p-12 lg:grid-cols-[1.1fr_0.9fr] lg:p-16">
        <div className="space-y-6">
          <h1 className="text-balance text-4xl font-semibold leading-[1.04] tracking-[-0.04em] sm:text-6xl">
            New articles, in your inbox.
          </h1>
          <ul className="space-y-3 text-base leading-7 text-background/80">
            <li>As they appear, or everything once a week.</li>
            <li>We use your address for the newsletter and nothing else.</li>
            <li>Every email has a link to change this or to stop.</li>
          </ul>
        </div>
        <div className="rounded-2xl bg-background p-6 text-foreground shadow-xl sm:p-8">
          {isEmailEnabled() ? (
            <NewsletterForm />
          ) : (
            <div className="space-y-3 text-sm leading-6">
              <p className="text-lg font-semibold">The newsletter is taking a break</p>
              <p>
                You can follow new articles with any feed reader:{" "}
                <a href="/rss.xml" className="font-medium text-primary underline underline-offset-4">
                  RSS feed
                </a>
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
