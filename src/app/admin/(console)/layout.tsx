import Link from "next/link";
import type { ReactNode } from "react";

import { AdminNavigation, ConsoleMenu } from "@/components/admin/admin-navigation";
import { FocusKeeper } from "@/components/admin/focus-keeper";
import { SignOutButton } from "@/components/forms/sign-out-button";
import { CommandPalette, CommandPaletteTrigger } from "@/components/navigation/CommandPalette";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { adminNavigationFor } from "@/lib/admin/navigation";
import { auth } from "@/lib/auth";
import { siteConfig } from "@/lib/seo";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { readonly children: ReactNode }) {
  // Without the database the page says so, inside of this frame.
  const session = await auth().catch(() => null);
  const groups = adminNavigationFor(session?.user);
  const links = [
    ...groups.flatMap(({ items }) => items),
    { href: "/admin/account", label: "Your account" },
    { href: "/blog", label: "View the journal" },
  ];

  const brand = (
    <Link href="/admin/dashboard" className="block hover:no-underline">
      <span className="block text-base font-semibold tracking-tight">{siteConfig.name}</span>
      <span className="block text-xs text-background/70">Console</span>
    </Link>
  );
  const account = (
    <div className="space-y-3 border-t border-background/20 pt-4">
      <Link
        href="/admin/account"
        className="block rounded-lg px-3 py-2 text-sm hover:bg-background/10 hover:no-underline"
      >
        <span className="block truncate font-medium">{session?.user?.name ?? "Your account"}</span>
        <span className="block truncate text-xs text-background/70">{session?.user?.email}</span>
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-1 pl-3">
        <ThemeToggle />
        <SignOutButton />
      </div>
    </div>
  );

  return (
    <div className="bg-background lg:fixed lg:inset-0 lg:overflow-hidden">
      <CommandPalette links={links} />
      <FocusKeeper />
      <div className="mx-auto flex w-full max-w-[100rem] flex-col lg:h-full lg:flex-row lg:gap-6 lg:p-6">
        <header data-inverted="" className="sticky top-0 z-40 flex h-16 items-center justify-between gap-3 bg-foreground px-4 text-background lg:hidden">
          {brand}
          <div className="flex items-center gap-2">
            <CommandPaletteTrigger />
            <ConsoleMenu>
              <AdminNavigation groups={groups} />
              {account}
            </ConsoleMenu>
          </div>
        </header>
        <aside
          aria-label="Console"
          data-inverted=""
          className="hidden w-60 shrink-0 flex-col gap-5 overflow-hidden rounded-3xl bg-foreground p-4 text-background lg:flex"
        >
          <div className="space-y-4 px-3 pt-2">
            {brand}
            <CommandPaletteTrigger />
          </div>
          <div className="-mr-2 min-h-0 flex-1 overflow-y-auto pr-2">
            <AdminNavigation groups={groups} />
          </div>
          {account}
        </aside>
        <main
          id="main-content"
          className="min-h-0 min-w-0 flex-1 overscroll-contain px-4 py-6 sm:px-6 lg:premium-surface lg:overflow-y-auto lg:rounded-3xl lg:p-9"
        >
          {process.env.MAINTENANCE_MODE === "true" ? (
            <div className="mb-6 rounded-2xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm">
              <p className="font-semibold">Maintenance mode is on</p>
              <p className="mt-1">
                Visitors see the maintenance page. Set <code>MAINTENANCE_MODE</code> to <code>false</code> when you are
                done.
              </p>
            </div>
          ) : null}
          <div className="space-y-8 text-sm leading-6 text-foreground">{children}</div>
        </main>
      </div>
    </div>
  );
}
