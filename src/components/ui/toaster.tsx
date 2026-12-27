"use client";

import type { CSSProperties } from "react";
import { Toaster as Sonner } from "sonner";

import { useTranslator } from "@/i18n/client";
import { useTheme } from "@/components/theme/theme-provider";

/** The colors of the library stay just below the contrast that small text needs. */
const DARKER = {
  "--success-text": "hsl(140 100% 20%)",
  "--error-text": "hsl(360 100% 36%)",
  "--info-text": "hsl(210 92% 34%)",
  "--warning-text": "hsl(31 92% 28%)",
} as CSSProperties;

/** Short messages after an action, in the colors of the chosen theme. */
export function Toaster() {
  const { theme } = useTheme();
  const t = useTranslator();
  return (
    <Sonner
      richColors
      closeButton
      theme={theme}
      position="top-center"
      containerAriaLabel={t("messages")}
      style={theme === "dark" ? undefined : DARKER}
      toastOptions={{ duration: 5000, closeButtonAriaLabel: t("messages.close") }}
    />
  );
}
