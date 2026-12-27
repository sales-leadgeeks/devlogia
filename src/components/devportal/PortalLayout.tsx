import Link from "next/link";

import type { DeveloperDocNavSection } from "@/lib/devportal/docs";
import { getDeveloperDocNav } from "@/lib/devportal/docs";

const secondaryNav: DeveloperDocNavSection = {
  title: "Tools",
  items: [
    { title: "API playground", href: "/developers/playground", description: "Try the API from your browser." },
    { title: "Submit a plugin", href: "/developers/submissions", description: "Send a plugin and see what became of it." },
    { title: "Webhook tester", href: "/developers/webhooks/tester", description: "Send a signed message to your server." },
  ],
};

type DeveloperPortalLayoutProps = {
  children: React.ReactNode;
  activePath?: string;
};

function resolveActive(pathname?: string) {
  if (!pathname) return "";
  return pathname.replace(/\/$/, "");
}

function Sections({ sections, current }: { readonly sections: readonly DeveloperDocNavSection[]; readonly current: string }) {
  return (
    <div className="space-y-6">
      {sections.map((section) => (
        <div key={section.title} className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{section.title}</p>
          <ul className="space-y-1">
            {section.items.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={current === item.href ? "page" : undefined}
                  className="block rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted/60 hover:text-foreground hover:no-underline aria-[current=page]:bg-primary/10 aria-[current=page]:font-medium aria-[current=page]:text-primary"
                >
                  {item.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function DeveloperPortalLayout({ children, activePath }: DeveloperPortalLayoutProps) {
  const sections = [...getDeveloperDocNav(), secondaryNav];
  const current = resolveActive(activePath);
  const page = sections.flatMap(({ items }) => items).find(({ href }) => href === current);

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-8 pb-16 lg:flex-row">
      <nav aria-label="Developer portal navigation" className="shrink-0 lg:w-56 lg:border-r lg:border-border lg:pr-6">
        <p className="mb-4 hidden text-sm font-semibold lg:block">
          <Link href="/developers">Developer portal</Link>
        </p>
        {/* On a phone the page itself comes first. The key closes it after a tap on a link. */}
        <details key={current} className="rounded-xl border border-border lg:hidden">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">{page ? page.title : "Developer portal"}</summary>
          <div className="border-t border-border p-4">
            <Sections sections={sections} current={current} />
          </div>
        </details>
        <div className="sticky top-24 hidden lg:block">
          <Sections sections={sections} current={current} />
        </div>
      </nav>
      <div className="min-w-0 flex-1 lg:pl-6">{children}</div>
    </div>
  );
}
