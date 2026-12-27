import type { PostStatus } from "@prisma/client";

import { Badge } from "@/components/ui/badge";
import type { ContentKind, LifecycleAction } from "@/lib/cms/lifecycle";

type StatusCopy = {
  readonly label: string;
  readonly variant: "default" | "success" | "info" | "warning";
  readonly describe: (kind: ContentKind) => string;
};

export const STATUS_COPY: Record<PostStatus, StatusCopy> = {
  DRAFT: {
    label: "Draft",
    variant: "default",
    describe: (kind) => `Only people with access to the console can see this ${kind}.`,
  },
  IN_REVIEW: {
    label: "In review",
    variant: "warning",
    describe: (kind) => `Somebody other than the author has to approve this ${kind} before it can be published.`,
  },
  CHANGES_REQUESTED: {
    label: "Changes requested",
    variant: "warning",
    describe: () => "The reviewer asked for changes. Submit it again when they are done.",
  },
  APPROVED: {
    label: "Approved",
    variant: "info",
    describe: (kind) => `Reviewed and ready. This ${kind} can be published or scheduled.`,
  },
  SCHEDULED: {
    label: "Scheduled",
    variant: "info",
    describe: (kind) => `This ${kind} goes live by itself.`,
  },
  PUBLISHED: {
    label: "Published",
    variant: "success",
    describe: (kind) => `This ${kind} is live. Changes appear on the site when you update it.`,
  },
};

export const POST_STATUSES = Object.keys(STATUS_COPY) as PostStatus[];

export function StatusBadge({ status }: { readonly status: PostStatus }) {
  const { label, variant } = STATUS_COPY[status];
  return <Badge variant={variant}>{label}</Badge>;
}

export function actionLabel(action: LifecycleAction, status: PostStatus) {
  const labels: Record<LifecycleAction, string> = {
    submit: "Submit for review",
    withdraw: "Back to draft",
    request_changes: "Request changes",
    approve: "Approve",
    schedule: status === "SCHEDULED" ? "Reschedule" : "Schedule",
    unschedule: "Cancel schedule",
    publish: "Publish",
    unpublish: "Unpublish",
  };
  return labels[action];
}
