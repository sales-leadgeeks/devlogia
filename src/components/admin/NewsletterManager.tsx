"use client";

import type { SubscriptionFrequency } from "@prisma/client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { LocalTime } from "@/components/ui/local-time";
import type { AnnouncementState } from "@/lib/admin/newsletter";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

type Announced = {
  readonly id: string;
  readonly title: string;
  readonly publishedAt: string | null;
  readonly state: AnnouncementState;
  readonly recipients: number;
  readonly sentAt: string | null;
};

const people = (count: number) => `${count} ${count === 1 ? "person" : "people"}`;

export function AnnouncementList({ posts, canManage }: { readonly posts: readonly Announced[]; readonly canManage: boolean }) {
  const router = useRouter();
  const [chosen, setChosen] = useState<Announced | null>(null);
  const { isPending, error, run } = useAction();

  async function change(post: Announced, method: "POST" | "DELETE", done: string) {
    if (await run(() => sendJson(method, `/api/admin/newsletter/announcements/${post.id}`))) {
      toast.success(done);
      setChosen(null);
      router.refresh();
    }
  }

  const waiting = posts.filter(({ state }) => state === "waiting").length;

  async function stopAll() {
    const result = await run(() => sendJson<{ stopped: number }>("DELETE", "/api/admin/newsletter/announcements"));
    if (result) {
      toast.success(result.stopped === 1 ? "One post will not be sent" : `${result.stopped} posts will not be sent`);
      router.refresh();
    }
  }

  return (
    <>
      {chosen ? null : <FormError>{error}</FormError>}
      {canManage && waiting > 1 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm">
          <p>{waiting} posts are waiting. Everybody who wants every article gets an email about each of them.</p>
          <Button type="button" size="sm" variant="outline" isBusy={isPending} onClick={() => void stopAll()}>
            Stop all {waiting}
          </Button>
        </div>
      ) : null}
      <ul className="divide-y divide-border rounded-xl border border-border">
        {posts.map((post) => (
          <li key={post.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0 space-y-0.5">
              <p className="break-words font-medium">{post.title}</p>
              <p className="text-xs text-muted-foreground">
                {post.state === "sent" && post.sentAt ? (
                  <>
                    Sent to {people(post.recipients)} on <LocalTime value={post.sentAt} />
                  </>
                ) : post.state === "waiting" ? (
                  "Goes out in a few minutes. Until then it can be stopped"
                ) : post.state === "canceled" ? (
                  post.recipients > 0 ? `Stopped after ${people(post.recipients)}` : "Will not be sent"
                ) : (
                  "Not sent to subscribers"
                )}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {post.state === "waiting" ? <Badge variant="warning">Waiting</Badge> : null}
              {canManage && post.state === "waiting" ? (
                <Button type="button" size="sm" variant="outline" isBusy={isPending} onClick={() => void change(post, "DELETE", "It will not be sent")}>
                  Do not send<span className="sr-only"> “{post.title}”</span>
                </Button>
              ) : null}
              {canManage && (post.state === "none" || (post.state === "canceled" && post.recipients === 0)) ? (
                <Button type="button" size="sm" variant="outline" isBusy={isPending} onClick={() => setChosen(post)}>
                  Send<span className="sr-only"> “{post.title}”</span>
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {chosen ? (
        <ConfirmDialog
          title={`Send “${chosen.title}” to all subscribers?`}
          description="Everybody who wants every article gets an email within a few minutes. A sent email cannot be taken back."
          confirmLabel="Send"
          isBusy={isPending}
          onClose={() => setChosen(null)}
          onConfirm={() => void change(chosen, "POST", "On its way")}
        >
          {error ? <FormError>{error}</FormError> : null}
        </ConfirmDialog>
      ) : null}
    </>
  );
}

type Subscriber = {
  readonly id: string;
  readonly email: string;
  readonly frequency: SubscriptionFrequency;
  readonly createdAt: string;
};

export function SubscriberList({ subscribers, canManage }: { readonly subscribers: readonly Subscriber[]; readonly canManage: boolean }) {
  const router = useRouter();
  const [deleted, setDeleted] = useState<Subscriber | null>(null);
  const { isPending, error, run } = useAction();

  return (
    <>
      <ul className="divide-y divide-border rounded-xl border border-border">
        {subscribers.map((subscriber) => (
          <li key={subscriber.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="break-all font-medium">{subscriber.email}</p>
              <p className="text-xs text-muted-foreground">
                {subscriber.frequency === "WEEKLY" ? "Once a week" : "Every article"}, since <LocalTime value={subscriber.createdAt} format="date" />
              </p>
            </div>
            {canManage ? (
              <Button type="button" size="sm" variant="outline" onClick={() => setDeleted(subscriber)}>
                Delete<span className="sr-only"> {subscriber.email}</span>
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {deleted ? (
        <ConfirmDialog
          title={`Delete ${deleted.email}?`}
          description="The address and everything about it is removed for good. They can subscribe again at any time."
          confirmLabel="Delete"
          isDestructive
          isBusy={isPending}
          onClose={() => setDeleted(null)}
          onConfirm={async () => {
            if (await run(() => sendJson("DELETE", `/api/admin/newsletter/subscribers/${deleted.id}`))) {
              toast.success("Deleted");
              setDeleted(null);
              router.refresh();
            }
          }}
        >
          {error ? <FormError>{error}</FormError> : null}
        </ConfirmDialog>
      ) : null}
    </>
  );
}
