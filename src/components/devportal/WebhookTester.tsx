"use client";

import { useState } from "react";

import { FormError } from "@/components/account/AuthCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

const post = {
  id: "cmc1x0a9b0001",
  slug: "hello-world",
  title: "Hello world",
  status: "PUBLISHED",
  publishedAt: "2026-07-01T09:00:00.000Z",
  changedAt: "2026-07-01T09:00:02.417Z",
  url: "https://example.com/blog/hello-world",
};
const page = { ...post, id: "cmc1x0a9b0002", slug: "about", title: "About", url: "https://example.com/about" };

/** What the site sends, see `cms/engine.ts`. */
const TEMPLATES = {
  "post.published": post,
  "post.updated": { ...post, slug: "hello", url: "https://example.com/blog/hello", previousUrl: post.url },
  "post.unpublished": { ...post, status: "DRAFT" },
  "page.published": page,
  "page.updated": page,
  "page.unpublished": { ...page, status: "DRAFT" },
};

type TesterResult = {
  status: number;
  latencyMs: number;
  body: string;
  timestamp: string;
};

type TemplateKey = keyof typeof TEMPLATES;

export function WebhookTester() {
  const [template, setTemplate] = useState<TemplateKey>("post.published");
  const [targetUrl, setTargetUrl] = useState("https://localhost:3001/webhooks/devlogia");
  const [headers, setHeaders] = useState("X-Debug: true");
  const [payload, setPayload] = useState(() => JSON.stringify(TEMPLATES["post.published"], null, 2));
  const [result, setResult] = useState<TesterResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function selectTemplate(next: TemplateKey) {
    setTemplate(next);
    setPayload(JSON.stringify(TEMPLATES[next], null, 2));
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    let parsedPayload: unknown;
    try {
      parsedPayload = JSON.parse(payload);
    } catch (cause) {
      setError(`The payload is not valid JSON. ${cause instanceof Error ? cause.message : ""}`);
      return;
    }
    setIsSubmitting(true);
    setError(null);
    setResult(null);
    try {
      const additionalHeaders = headers
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .reduce<Record<string, string>>((acc, line) => {
          const [key, ...rest] = line.split(":");
          if (key && rest.length) {
            acc[key.trim()] = rest.join(":").trim();
          }
          return acc;
        }, {});

      const response = await fetch("/api/devportal/webhooks/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: targetUrl,
          event: template,
          payload: parsedPayload,
          headers: additionalHeaders,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(body.error ?? `Webhook failed (${response.status})`);
      }
      setResult({
        status: body.result?.status ?? response.status,
        latencyMs: body.result?.latencyMs ?? 0,
        body: typeof body.result?.body === "string" ? body.result.body : JSON.stringify(body.result?.body ?? {}, null, 2),
        timestamp: body.result?.timestamp ?? new Date().toISOString(),
      });
      setError(null);
    } catch (err) {
      console.error("Webhook test failed", err);
      setError(err instanceof Error ? err.message : "Unable to send webhook");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Webhook tester</h1>
        <p className="text-sm text-muted-foreground">
          Sends the same message as the site does when something is published, changed or taken offline, and shows what your server answers. It is signed with the key for tests, <code>WEBHOOK_SIGNING_KEY</code>.
        </p>
      </header>
      <form onSubmit={submit} className="space-y-4">
        <label className="grid gap-2 text-sm">
          <span className="font-medium">Event</span>
          <select
            value={template}
            onChange={(event) => selectTemplate(event.target.value as TemplateKey)}
            className="rounded-md border border-input bg-background px-3 py-2 text-sm"
          >
            {Object.keys(TEMPLATES).map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-2 text-sm">
          <span className="font-medium">Target URL</span>
          <Input value={targetUrl} onChange={(event) => setTargetUrl(event.target.value)} required />
        </label>
        <label className="grid gap-2 text-sm">
          <span className="font-medium">Additional headers (one per line)</span>
          <Textarea value={headers} onChange={(event) => setHeaders(event.target.value)} rows={3} />
        </label>
        <label className="grid gap-2 text-sm">
          <span className="font-medium">Payload (JSON)</span>
          <Textarea value={payload} onChange={(event) => setPayload(event.target.value)} rows={8} required />
        </label>
        <div className="flex justify-end">
          <Button type="submit" isBusy={isSubmitting}>
            {isSubmitting ? "Sending…" : "Send test event"}
          </Button>
        </div>
      </form>
      <FormError>{error}</FormError>
      <p role="status" className="sr-only">
        {result ? `The server answered with status ${result.status}.` : ""}
      </p>
      {result ? (
        <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-medium text-foreground">Status: {result.status}</span>
            <span className="text-muted-foreground">Latency: {result.latencyMs.toFixed(0)}ms</span>
            <span className="text-muted-foreground">{new Date(result.timestamp).toLocaleString()}</span>
          </div>
          <pre className="overflow-x-auto whitespace-pre-wrap rounded-md bg-background p-3 text-xs">
            <code>{result.body}</code>
          </pre>
        </div>
      ) : null}
    </div>
  );
}
