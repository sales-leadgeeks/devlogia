"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { SubmissionStatus, submissionName } from "@/components/devportal/SubmissionStatus";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LocalTime } from "@/components/ui/local-time";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, fetchJson, sendJson } from "@/lib/client/fetch-json";
import type { Submission } from "@/lib/devportal/submissions";
import { useAction } from "@/lib/hooks/use-action";
import { useAsyncData } from "@/lib/hooks/use-async-data";

type Draft = { readonly id: string | null; readonly repoUrl: string; readonly version: string; readonly manifest: string; readonly scopes: string };

const EMPTY: Draft = { id: null, repoUrl: "", version: "1.0.0", manifest: '{\n  "name": "My plugin",\n  "version": "1.0.0"\n}', scopes: "posts:read" };

/** Null for people who are not signed in: they can read the portal, but not submit. */
async function loadSubmissions(signal: AbortSignal) {
  try {
    return (await fetchJson<{ submissions: Submission[] }>("/api/devportal/submissions?limit=100", { signal })).submissions;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return null;
    }
    throw error;
  }
}

export function SubmissionsConsole() {
  const { data: submissions, error: loadError, isLoading, reload } = useAsyncData(loadSubmissions);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const { isPending, error, run } = useAction();
  const change = (fields: Partial<Draft>) => setDraft((current) => ({ ...current, ...fields }));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { id, scopes, ...fields } = draft;
    const body = { ...fields, scopes: scopes.split(",").map((scope) => scope.trim()).filter(Boolean) };
    if (await run(() => (id ? sendJson("PATCH", `/api/devportal/submissions/${id}`, body) : sendJson("POST", "/api/devportal/submissions", body)))) {
      toast.success("Sent for review");
      setDraft(EMPTY);
      reload();
    }
  }

  if (isLoading && submissions === null) {
    return <p role="status">Loading your submissions…</p>;
  }
  if (loadError) {
    return (
      <div role="alert" className="space-y-3 rounded-xl border border-border p-6 text-sm">
        <p>{loadError}</p>
        <Button type="button" variant="outline" onClick={reload}>
          Try again
        </Button>
      </div>
    );
  }
  if (!submissions) {
    return (
      <p className="rounded-xl border border-dashed border-border p-10 text-center text-sm">
        <Link href="/admin/login" className="underline underline-offset-4">
          Sign in
        </Link>{" "}
        to submit a plugin.
      </p>
    );
  }

  return (
    <div className="space-y-10">
      <section aria-labelledby="yours" className="space-y-4">
        <h2 id="yours" className="text-xl font-semibold tracking-tight">
          Your submissions
        </h2>
        {submissions.length === 0 ? (
          <p className="text-sm text-muted-foreground">None yet. Send the first one with the form below.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {submissions.map((submission) => (
              <li key={submission.id} className="space-y-2 p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">
                    {submissionName(submission)} {submission.version}
                  </p>
                  <SubmissionStatus status={submission.status} />
                </div>
                <p className="break-all text-muted-foreground">
                  {submission.repoUrl}, sent <LocalTime value={submission.createdAt} />
                </p>
                {submission.notes ? <blockquote className="whitespace-pre-wrap border-l-2 border-amber-500 pl-3">{submission.notes}</blockquote> : null}
                <Button type="button" size="sm" variant="outline" onClick={() => setDraft({ ...submission, scopes: submission.scopes.join(", ") })}>
                  Change and send again
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="new" className="space-y-4">
        <h2 id="new" className="text-xl font-semibold tracking-tight">
          {draft.id ? `Change “${submissionName(draft)}”` : "Submit a plugin"}
        </h2>
        <form onSubmit={handleSubmit} className="max-w-xl space-y-5">
          <div className="space-y-2">
            <Label htmlFor="repo">Repository</Label>
            <Input id="repo" type="url" required maxLength={512} placeholder="https://github.com/you/plugin" value={draft.repoUrl} onChange={(event) => change({ repoUrl: event.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="version">Version</Label>
            <Input id="version" required maxLength={32} className="max-w-40" value={draft.version} onChange={(event) => change({ version: event.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="manifest">Manifest</Label>
            <Textarea
              id="manifest"
              required
              maxLength={20_000}
              spellCheck={false}
              aria-describedby="manifest-hint"
              className="min-h-40 font-mono text-sm"
              value={draft.manifest}
              onChange={(event) => change({ manifest: event.target.value })}
            />
            <p id="manifest-hint" className="text-xs text-muted-foreground">
              JSON with at least a name and a version. The name is the one in the catalogue.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="scopes">What the plugin may do</Label>
            <Input id="scopes" value={draft.scopes} aria-describedby="scopes-hint" onChange={(event) => change({ scopes: event.target.value })} />
            <p id="scopes-hint" className="text-xs text-muted-foreground">
              Scopes such as posts:read, separated by commas.
            </p>
          </div>
          <FormError>{error}</FormError>
          <div className="flex gap-2">
            <Button type="submit" disabled={isPending}>
              {isPending ? "Sending…" : "Send for review"}
            </Button>
            {draft.id ? (
              <Button type="button" variant="ghost" onClick={() => setDraft(EMPTY)}>
                Cancel
              </Button>
            ) : null}
          </div>
        </form>
      </section>
    </div>
  );
}
