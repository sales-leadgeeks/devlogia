import type { ReactNode } from "react";

import { RootDocument } from "@/app/RootDocument";
import { buildMetadata } from "@/lib/seo";

export const metadata = { ...buildMetadata(), robots: { index: false, follow: false } };

export default function MaintenanceRootLayout({ children }: { readonly children: ReactNode }) {
  return <RootDocument>{children}</RootDocument>;
}
