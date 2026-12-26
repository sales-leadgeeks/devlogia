"use client";

import { Toaster as Sonner } from "sonner";

import { useTheme } from "@/components/theme/theme-provider";

/** Short messages after an action, in the colors of the chosen theme. */
export function Toaster() {
  const { theme } = useTheme();
  return <Sonner richColors closeButton theme={theme} position="top-center" toastOptions={{ duration: 5000 }} />;
}
