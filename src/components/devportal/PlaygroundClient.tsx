"use client";

import "swagger-ui-dist/swagger-ui.css";

import { useCallback, useEffect, useRef, useState } from "react";

import { fetchJson } from "@/lib/client/fetch-json";
import { useAsyncData } from "@/lib/hooks/use-async-data";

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
  requestInterceptor(request: SwaggerRequest): SwaggerRequest;
}) => SwaggerUIInstance) & {
  presets: { apis: unknown };
};

type PlaygroundClientProps = {
  schemaUrl: string;
  tokenEndpoint: string;
  sandboxKey?: string;
};

type TokenResponse = {
  token: string;
  expiresAt?: string;
};

export function PlaygroundClient({ schemaUrl, tokenEndpoint, sandboxKey }: PlaygroundClientProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const uiRef = useRef<SwaggerUIInstance | null>(null);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);

  const mintToken = useCallback(
    async (signal: AbortSignal) => {
      const { token: minted } = await fetchJson<TokenResponse>(tokenEndpoint, {
        method: "POST",
        headers: sandboxKey ? { "X-Devportal-Sandbox-Key": sandboxKey } : undefined,
        signal,
      });
      return minted;
    },
    [sandboxKey, tokenEndpoint],
  );
  const { data: token, error: tokenError, isLoading: isRefreshing, reload: refreshToken } = useAsyncData(mintToken);
  const error = tokenError ?? bootstrapError;

  const bootstrap = useCallback(async () => {
    if (!containerRef.current || !token) {
      return;
    }

    const [{ default: swaggerBundle }, { default: SwaggerUIStandalonePreset }] = await Promise.all([
      import("swagger-ui-dist/swagger-ui-bundle.js"),
      import("swagger-ui-dist/swagger-ui-standalone-preset.js"),
    ]);

    const SwaggerUIBundle = swaggerBundle as unknown as SwaggerUIBundleType;

    if (uiRef.current) {
      uiRef.current.destroy();
      uiRef.current = null;
    }

    uiRef.current = SwaggerUIBundle({
      domNode: containerRef.current,
      url: schemaUrl,
      presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset],
      docExpansion: "none",
      displayRequestDuration: true,
      requestInterceptor(request: SwaggerRequest) {
        if (token) {
          request.headers = {
            ...(request.headers ?? {}),
            Authorization: `Bearer ${token}`,
          };
        }
        if (sandboxKey) {
          request.headers = {
            ...(request.headers ?? {}),
            "X-Devportal-Sandbox-Key": sandboxKey,
          };
        }
        return request;
      },
    });
  }, [schemaUrl, sandboxKey, token]);

  useEffect(() => {
    bootstrap().catch((err) => {
      console.error("Failed to bootstrap Swagger UI", err);
      setBootstrapError(err instanceof Error ? err.message : "Unable to load playground");
    });

    return () => {
      if (uiRef.current) {
        uiRef.current.destroy();
        uiRef.current = null;
      }
    };
  }, [bootstrap]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-4 py-3 text-sm">
        <div>
          <p className="font-medium text-foreground">Sandbox auth</p>
          <p className="text-xs text-muted-foreground">
            Requests automatically include the latest sandbox token. Regenerate whenever scopes change.
          </p>
        </div>
        <button
          type="button"
          onClick={refreshToken}
          className="rounded-md border border-border px-3 py-2 text-xs font-medium hover:bg-muted"
          disabled={isRefreshing}
        >
          {isRefreshing ? "Refreshing…" : "Refresh token"}
        </button>
      </div>
      {error ? (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}
      <div
        ref={containerRef}
        // Swagger UI only comes in light colors.
        className="swagger-light min-h-[600px] overflow-hidden rounded-lg border border-border bg-white text-slate-900"
      />
    </div>
  );
}
