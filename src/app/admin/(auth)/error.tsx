"use client";

import { ErrorPage, type ErrorPageProps } from "@/components/feedback/ErrorPage";

export default function AccountError(props: ErrorPageProps) {
  return <ErrorPage {...props} home={{ href: "/admin/login", label: "Go to sign in" }} />;
}
