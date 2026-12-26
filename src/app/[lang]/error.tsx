"use client";

import { ErrorPage, type ErrorPageProps } from "@/components/feedback/ErrorPage";
import { useTranslator } from "@/i18n/client";

export default function PublicError(props: ErrorPageProps) {
  const t = useTranslator();
  return <ErrorPage {...props} home={{ href: t.href("/blog"), label: t("notFound.journal") }} />;
}
