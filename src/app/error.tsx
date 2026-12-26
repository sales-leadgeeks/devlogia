"use client";

import { ErrorPage, type ErrorPageProps } from "@/components/feedback/ErrorPage";

export default function RootError(props: ErrorPageProps) {
  return <ErrorPage {...props} home={{ href: "/", label: "Home" }} />;
}
