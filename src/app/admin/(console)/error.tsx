"use client";

import { ErrorPage, type ErrorPageProps } from "@/components/feedback/ErrorPage";

export default function ConsoleError(props: ErrorPageProps) {
  return (
    <ErrorPage
      {...props}
      home={{ href: "/admin/dashboard", label: "Dashboard" }}
      hint="Text you were writing is safe: the editor keeps unsaved changes in this browser and offers them when you open the post again."
    />
  );
}
