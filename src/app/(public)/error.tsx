"use client";

import { ErrorPage, type ErrorPageProps } from "@/components/feedback/ErrorPage";

export default function PublicError(props: ErrorPageProps) {
  return <ErrorPage {...props} home={{ href: "/blog", label: "Go to the journal" }} />;
}
