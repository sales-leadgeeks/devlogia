"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { ImportStatusBadge } from "@/components/admin/import/ImportStatusBadge";
import { Button } from "@/components/ui/button";
import type { ImportProgress } from "@/lib/admin/imports";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";
import type { ImportOptions } from "@/lib/import/run";

const OPTIONS: ReadonlyArray<{ name: keyof ImportOptions; label: string; hint: string }> = [
  { name: "keepPublished", label: "Publish what was published", hint: "With the old dates. Turn it off to get drafts only." },
  { name: "copyImages", label: "Copy pictures", hint: "From the old site into the media library. The old site has to be online." },
  { name: "importComments", label: "Take comments along", hint: "Only those that were approved. WordPress exports have them." },
];

const PAUSE_MS = 400;

/** The options before the start, the progress while it runs, and the result after that. */
export function ImportRun({ initial }: { readonly initial: ImportProgress }) {
  const router = useRouter();
  const [state, setState] = useState(initial);
  const { isPending, error, run } = useAction();
  const { status, counts } = state;
  const total = counts.PENDING + counts.DONE + counts.SKIPPED + counts.FAILED;
  const isRunning = status === "RUNNING";

  async function send(body: object) {
    const result = await run(() => sendJson<{ import: ImportProgress }>("POST", `/api/admin/imports/${state.id}`, body));
    if (result) {
      setState(result.import);
    }
    return result?.import ?? null;
  }

  const finish = useEffectEvent((next: ImportProgress) => {
    setState(next);
    toast.success(next.counts.FAILED > 0 ? "The import is finished, with some failures" : "The import is finished");
    router.refresh();
  });

  useEffect(() => {
    if (!isRunning) {
      return;
    }
    let isActive = true;
    void (async () => {
      while (isActive) {
        try {
          const { import: next } = await sendJson<{ import: ImportProgress }>("POST", `/api/admin/imports/${state.id}`, { action: "run" });
          if (!isActive) {
            return;
          }
          if (next.status !== "RUNNING") {
            finish(next);
            return;
          }
          setState(next);
        } catch {
          // The connection or the server is gone for a moment. The import waits where it is.
        }
        await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
      }
    })();
    return () => {
      isActive = false;
    };
  }, [isRunning, state.id]);

  async function handleStart(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await send({ action: "start", options: Object.fromEntries([...OPTIONS.map(({ name }) => name), "skipTaken"].map((name) => [name, form.get(name) === "on"])) });
  }

  return (
    <section aria-label="Import" className="space-y-4 rounded-xl border border-border bg-muted/30 p-5">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <ImportStatusBadge status={status} />
        <p role="status">
          {status === "READY"
            ? `${total} ${total === 1 ? "entry" : "entries"} found. Nothing has been created yet.`
            : `${counts.DONE} created, ${counts.SKIPPED} left out, ${counts.FAILED} failed${isRunning ? `, ${counts.PENDING} to go` : ""}.`}
        </p>
      </div>
      {state.notes ? <p className="whitespace-pre-line text-sm text-muted-foreground">{state.notes}</p> : null}

      {status === "READY" ? (
        <form onSubmit={(event) => void handleStart(event)} className="space-y-4">
          {state.taken > 0 ? (
            <label className="flex items-start gap-3 rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm">
              <input type="checkbox" name="skipTaken" defaultChecked={state.isOwnExport} className="mt-0.5 size-4" />
              <span>
                <span className="block font-medium">Leave out what has an address that is taken here ({state.taken})</span>
                <span className="block text-xs leading-5 text-muted-foreground">
                  {state.isOwnExport
                    ? "Keep this on if the file is an export of this site. Otherwise everything is here twice, and the copies get a number at the end of their address."
                    : "Turn this on only if these are the same articles. Otherwise they get a number at the end of their address."}
                </span>
              </span>
            </label>
          ) : null}
          <fieldset disabled={isPending} className="grid gap-3 sm:grid-cols-3">
            <legend className="sr-only">Options</legend>
            {OPTIONS.map(({ name, label, hint }) => (
              <label key={name} className="flex items-start gap-3 text-sm">
                <input type="checkbox" name={name} defaultChecked className="mt-0.5 size-4" />
                <span>
                  <span className="block font-medium">{label}</span>
                  <span className="block text-xs leading-5 text-muted-foreground">{hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <p className="text-xs text-muted-foreground">Subscribers get no emails about imported posts, and webhooks are not called.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" isBusy={isPending}>
              Start import
            </Button>
            <Button type="button" variant="outline" isBusy={isPending} onClick={() => void send({ action: "cancel" })}>
              Discard
            </Button>
          </div>
        </form>
      ) : null}
      {isRunning ? (
        <div className="space-y-3">
          <progress aria-label="Progress" max={total} value={total - counts.PENDING} className="h-2 w-full accent-primary" />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              Keep this page open, or come back later: the job runner goes on every five minutes.
            </p>
            <Button type="button" size="sm" variant="outline" isBusy={isPending} onClick={() => void send({ action: "cancel" })}>
              Stop
            </Button>
          </div>
        </div>
      ) : null}
      {status === "DONE" && counts.FAILED > 0 ? (
        <Button type="button" variant="outline" isBusy={isPending} onClick={() => void send({ action: "retry" })}>
          Try the failed ones again
        </Button>
      ) : null}
      <FormError>{error}</FormError>
    </section>
  );
}
