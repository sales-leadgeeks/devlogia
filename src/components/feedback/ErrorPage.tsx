"use client";

import Link from "next/link";
import { useEffect } from "react";

import { NoticePage } from "@/components/feedback/NoticePage";
import { Button } from "@/components/ui/button";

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
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert">
      <NoticePage
        code="Error"
        title="This page did not load"
        actions={
          <>
            <Button type="button" onClick={retry}>
              Try again
            </Button>
            <Button asChild variant="outline">
              <Link href={home.href}>{home.label}</Link>
            </Button>
          </>
        }
      >
        <p>Something went wrong on our side. Trying again often helps, because many problems last only a moment.</p>
        {hint ? <p>{hint}</p> : null}
        {error.digest ? (
          <p className="text-sm">
            If it keeps happening, tell us this code: <code className="select-all font-mono text-foreground">{error.digest}</code>
          </p>
        ) : null}
      </NoticePage>
    </div>
  );
}
