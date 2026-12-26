"use client";

import { Button } from "@/components/ui/button";
import { useTranslator } from "@/i18n/client";
import { useStatisticsConsent } from "@/lib/hooks/use-statistics-consent";

/** Shows and changes the answer to the consent banner. */
export function StatisticsChoice({ service }: { readonly service: string }) {
  const t = useTranslator();
  const { consent, decide } = useStatisticsConsent();
  if (consent === null) {
    return <div className="h-24" />;
  }
  if (consent === "blocked") {
    return <p>{t("cookies.dnt")}</p>;
  }
  return (
    <div className="space-y-4">
      <p role="status">{t(`cookies.current.${consent}`, { service })}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={consent === "granted"} onClick={() => decide("granted")}>
          {t("cookies.allow")}
        </Button>
        <Button type="button" variant="outline" disabled={consent === "denied"} onClick={() => decide("denied")}>
          {t("cookies.deny")}
        </Button>
      </div>
    </div>
  );
}
