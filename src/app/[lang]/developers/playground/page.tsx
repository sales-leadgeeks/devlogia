import type { Metadata } from "next";
import Link from "next/link";

import { PlaygroundClient } from "@/components/devportal/PlaygroundClient";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "API playground", description: "Try the API of this site from your browser." };

export default function PlaygroundPage() {
  return (
    <div className="space-y-8">
      <header className="space-y-3">
        <h1 className="text-3xl font-semibold tracking-tight">API playground</h1>
        <p className="text-sm text-muted-foreground">Try the API of this site from your browser. Requests are real: what you change here is changed.</p>
        <div className="flex flex-wrap gap-3 text-sm">
          <Button asChild size="sm" variant="outline">
            <Link href="/developers/docs/auth">How keys work</Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <a href="/api/openapi.json" target="_blank" rel="noreferrer">
              Download the schema
            </a>
          </Button>
        </div>
      </header>
      <PlaygroundClient schemaUrl="/api/openapi.json" />
    </div>
  );
}
