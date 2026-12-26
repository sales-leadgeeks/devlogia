import type { ImportStatus } from "@prisma/client";

import { Badge } from "@/components/ui/badge";

const LABELS: Record<ImportStatus, { readonly label: string; readonly variant: "default" | "info" | "success" | "warning" }> = {
  UPLOADING: { label: "Uploading", variant: "default" },
  READY: { label: "Not started", variant: "warning" },
  RUNNING: { label: "Running", variant: "info" },
  DONE: { label: "Finished", variant: "success" },
  CANCELED: { label: "Canceled", variant: "default" },
};

export function ImportStatusBadge({ status }: { readonly status: ImportStatus }) {
  return <Badge variant={LABELS[status].variant}>{LABELS[status].label}</Badge>;
}
