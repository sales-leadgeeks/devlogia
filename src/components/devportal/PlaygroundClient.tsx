"use client";

import "swagger-ui-dist/swagger-ui.css";

import { useEffect, useRef, useState } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type SwaggerRequest = {
  headers?: Record<string, string>;
  [key: string]: unknown;
};

type SwaggerUIInstance = {
  destroy: () => void;
};

type SwaggerUIBundleType = ((options: {
  domNode: HTMLElement;
  url: string;
  presets: unknown[];
  docExpansion: string;
  displayRequestDuration: boolean;
  onComplete(): void;
  requestInterceptor(request: SwaggerRequest): SwaggerRequest;
}) => SwaggerUIInstance) & {
  presets: { apis: unknown };
};

/** The explorer takes itself for a whole page, and its list of servers has no name. */
function nameParts(explorer: HTMLElement) {
  const set = (selector: string, attributes: Record<string, string>) =>
    explorer.querySelectorAll(selector).forEach((element) => Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, value)));
  set("select#servers", { "aria-label": "Server" });
  set("main", { role: "group", "aria-label": "Operations" });
  set("h1", { role: "heading", "aria-level": "2" });
}

/** The API explorer. The key stays in this page and is gone after a reload. */
export function PlaygroundClient({ schemaUrl }: { readonly schemaUrl: string }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const keyRef = useRef("");
  const [hasFailed, setHasFailed] = useState(false);

  useEffect(() => {
    let explorer: SwaggerUIInstance | null = null;
    let isGone = false;
    Promise.all([import("swagger-ui-dist/swagger-ui-bundle.js"), import("swagger-ui-dist/swagger-ui-standalone-preset.js")]).then(
      ([{ default: bundle }, { default: preset }]) => {
        if (isGone || !containerRef.current) {
          return;
        }
        const SwaggerUIBundle = bundle as unknown as SwaggerUIBundleType;
        explorer = SwaggerUIBundle({
          domNode: containerRef.current,
          url: schemaUrl,
          presets: [SwaggerUIBundle.presets.apis, preset],
          docExpansion: "none",
          displayRequestDuration: true,
          onComplete: () => containerRef.current && nameParts(containerRef.current),
          requestInterceptor: (request) =>
            keyRef.current ? { ...request, headers: { ...request.headers, Authorization: `Bearer ${keyRef.current}` } } : request,
        });
      },
      () => setHasFailed(true),
    );
    return () => {
      isGone = true;
      explorer?.destroy?.();
    };
  }, [schemaUrl]);

  return (
    <div className="space-y-4">
      <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-4">
        <Label htmlFor="playground-key">API key</Label>
        <Input
          id="playground-key"
          type="password"
          autoComplete="off"
          placeholder="devlogia_sk_…"
          aria-describedby="playground-key-hint"
          className="max-w-md"
          onChange={(event) => {
            keyRef.current = event.target.value.trim();
          }}
        />
        <p id="playground-key-hint" className="text-xs text-muted-foreground">
          Administrators create keys in the console. Without one, requests use your own session if you are signed in. The key is not stored.
        </p>
      </div>
      {hasFailed ? (
        <p role="alert" className="rounded-xl border border-border p-4 text-sm">
          The explorer could not be loaded. Reload the page.
        </p>
      ) : null}
      <div
        ref={containerRef}
        // Swagger UI only comes in light colors.
        className="swagger-light min-h-[600px] overflow-hidden rounded-lg border border-border bg-white text-slate-900"
      />
    </div>
  );
}
