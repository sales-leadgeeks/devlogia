import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { getDeveloperDocNav } from "@/lib/devportal/docs";

export const metadata: Metadata = { title: "Developers", description: "Guides and tools for working with this site." };

const TOOLS = [
  { href: "/developers/playground", title: "API playground", text: "Send requests from your browser and see the answers." },
  { href: "/developers/submissions", title: "Submit a plugin", text: "Send a plugin for the catalogue and see what became of it." },
  { href: "/developers/webhooks/tester", title: "Webhook tester", text: "Send a signed message to your server before the site does." },
];

type CardProps = { readonly href: string; readonly title: string; readonly text: string };

function Card({ href, title, text }: CardProps) {
  return (
    <li className="relative space-y-2 rounded-xl border border-border bg-card p-6 focus-within:border-foreground/40 hover:border-foreground/40">
      <h3 className="text-base font-semibold">
        <Link href={href} className="after:absolute after:inset-0 hover:no-underline">
          {title}
        </Link>
      </h3>
      <p className="text-sm text-muted-foreground">{text}</p>
    </li>
  );
}

export default function DevelopersLandingPage() {
  return (
    <div className="space-y-12">
      <header className="max-w-2xl space-y-5">
        <h1 className="text-balance text-4xl font-semibold tracking-tight">Build something that works with this site</h1>
        <p className="text-lg leading-8 text-muted-foreground">Read and write articles through the API, hear about changes through webhooks, and put your plugin into the catalogue. This part is a beta.</p>
        <Button asChild>
          <Link href="/developers/docs/auth">Start with an API key</Link>
        </Button>
      </header>
      {getDeveloperDocNav().map(({ title, items }) => (
        <section key={title} aria-label={title} className="space-y-4">
          <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
          <ul className="grid gap-4 md:grid-cols-2">
            {items.map((item) => (
              <Card key={item.href} href={item.href} title={item.title} text={item.description} />
            ))}
          </ul>
        </section>
      ))}
      <section aria-label="Tools" className="space-y-4">
        <h2 className="text-xl font-semibold tracking-tight">Tools</h2>
        <ul className="grid gap-4 md:grid-cols-2">
          {TOOLS.map((tool) => (
            <Card key={tool.href} {...tool} />
          ))}
        </ul>
      </section>
    </div>
  );
}
