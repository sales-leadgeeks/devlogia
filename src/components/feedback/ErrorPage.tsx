"use client";

import Link from "next/link";
import { useEffect } from "react";

import { NoticePage } from "@/components/feedback/NoticePage";
import { Button } from "@/components/ui/button";
import { useTranslator } from "@/i18n/client";
import { reportClientError } from "@/lib/client/report-error";

/** What Next.js passes to an `error.tsx`. */
export type ErrorPageProps = {
  readonly error: Error & { readonly digest?: string };
  /** Loads the data again and renders the page again. */
  readonly retry: () => void;
};

type Props = ErrorPageProps & {
  readonly home: { readonly href: string; readonly label: string };
  /** What is still safe, or what may help. */
  readonly hint?: string;
};

export function ErrorPage({ error, retry, home, hint }: Props) {
  const t = useTranslator();
  useEffect(() => {
    reportClientError(error);
  }, [error]);

  return (
    <div role="alert">
      <NoticePage
        code={t("error.code")}
        title={t("error.title")}
        actions={
          <>
            <Button type="button" onClick={retry}>
              {t("tryAgain")}
            </Button>
            <Button asChild variant="outline">
              <Link href={home.href}>{home.label}</Link>
            </Button>
          </>
        }
      >
        <p>{t("error.text")}</p>
        {hint ? <p>{hint}</p> : null}
        {error.digest ? (
          <p className="text-sm">
            {t("error.report")} <code className="select-all font-mono text-foreground">{error.digest}</code>
          </p>
        ) : null}
      </NoticePage>
    </div>
  );
}
