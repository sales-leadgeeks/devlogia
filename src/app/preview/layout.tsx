import type { ReactNode } from "react";

import { PublicShell } from "@/components/layout/PublicShell";
import { RootDocument } from "@/app/RootDocument";
import { translatorFor } from "@/i18n/translators";
import { buildMetadata } from "@/lib/seo";

export const metadata = { ...buildMetadata(), robots: { index: false, follow: false } };

/** Drafts the way readers will see them. */
export default function PreviewLayout({ children }: { readonly children: ReactNode }) {
  return (
    <RootDocument>
      <PublicShell t={translatorFor("en")}>{children}</PublicShell>
    </RootDocument>
  );
}
