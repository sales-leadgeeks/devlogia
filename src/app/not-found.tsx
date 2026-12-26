import type { Metadata } from "next";

import { PublicNotFound } from "@/components/feedback/PublicNotFound";
import { PublicShell } from "@/components/layout/PublicShell";

export const metadata: Metadata = { title: "Page not found" };

/** For addresses that no route matches. They have no layout of their own. */
export default function RootNotFound() {
  return (
    <PublicShell>
      <PublicNotFound />
    </PublicShell>
  );
}
