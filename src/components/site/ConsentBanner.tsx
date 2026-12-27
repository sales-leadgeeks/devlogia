"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import { useTranslator } from "@/i18n/client";
import { useStatisticsConsent } from "@/lib/hooks/use-statistics-consent";
import type { StatisticsScript } from "@/lib/visit-statistics";

const SCRIPT_ID = "visit-statistics";

/** Asks once, and loads the script only after a yes. */
export function ConsentBanner({ script }: { readonly script: StatisticsScript }) {
  const t = useTranslator();
  const { consent, decide } = useStatisticsConsent();

  useEffect(() => {
    if (consent !== "granted" || document.getElementById(SCRIPT_ID)) {
      return;
    }
    const element = Object.assign(document.createElement("script"), { id: SCRIPT_ID, src: script.src, defer: true });
    Object.entries(script.attributes).forEach(([name, value]) => element.setAttribute(name, value));
    document.head.append(element);
  }, [consent, script]);

  // How much of the window it takes depends on the language, the width and the size of the text.
  const banner = useRef<HTMLElement>(null);
  const isShown = consent === "unset";
  useEffect(() => {
    if (!isShown || !banner.current) {
      return;
    }
    const { style } = document.documentElement;
    const element = banner.current;
    const measure = () => style.setProperty("--bottom-bar", `${element.offsetHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
      style.removeProperty("--bottom-bar");
    };
  }, [isShown]);

  if (!isShown) {
    return null;
  }
  return (
    <section
      ref={banner}
      aria-label={t("cookies.title")}
      data-bottom-bar="fixed"
      className="fixed inset-x-3 bottom-3 z-40 mx-auto max-w-2xl rounded-2xl border border-border bg-card p-4 shadow-xl sm:p-5"
    >
      <p className="text-sm leading-6">{t("cookies.bannerText", { service: script.service })}</p>
      {/* Both answers look the same: nobody should be pushed to one of them. */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => decide("granted")}>
          {t("cookies.allow")}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => decide("denied")}>
          {t("cookies.deny")}
        </Button>
        <Link href={t.href("/cookies")} className="ml-1 text-sm underline underline-offset-4">
          {t("cookies.more")}
        </Link>
      </div>
    </section>
  );
}
