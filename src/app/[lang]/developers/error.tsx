"use client";

import { ErrorPage, type ErrorPageProps } from "@/components/feedback/ErrorPage";

export default function DevelopersError(props: ErrorPageProps) {
  return <ErrorPage {...props} home={{ href: "/developers", label: "Developer portal" }} />;
}
