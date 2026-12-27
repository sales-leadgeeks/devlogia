"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { splitLocale } from "@/i18n/config";
import { DeveloperPortalLayout } from "@/components/devportal/PortalLayout";

type DeveloperPortalLayoutClientProps = {
  children: ReactNode;
};

export function DeveloperPortalLayoutClient({ children }: DeveloperPortalLayoutClientProps) {
  // Pages that are built ahead know themselves as "/en/developers", the browser as "/developers".
  const { path } = splitLocale(usePathname());
  return <DeveloperPortalLayout activePath={path}>{children}</DeveloperPortalLayout>;
}
