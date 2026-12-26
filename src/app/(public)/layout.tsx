import type { ReactNode } from "react";

import { PublicShell } from "@/components/layout/PublicShell";

export default function PublicLayout({ children }: { readonly children: ReactNode }) {
  return <PublicShell>{children}</PublicShell>;
}
