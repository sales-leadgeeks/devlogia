import { Badge } from "@/components/ui/badge";
import type { Submission } from "@/lib/devportal/submissions";

const STATUS = {
  in_review: { label: "In review", variant: "info" },
  draft: { label: "Changes requested", variant: "warning" },
  approved: { label: "Approved", variant: "success" },
  rejected: { label: "Rejected", variant: "danger" },
} as const;

export function SubmissionStatus({ status }: { readonly status: Submission["status"] }) {
  return <Badge variant={STATUS[status].variant}>{STATUS[status].label}</Badge>;
}

/** The name in the manifest. It was checked when it was sent. */
export function submissionName({ manifest, repoUrl }: Pick<Submission, "manifest" | "repoUrl">) {
  try {
    return String((JSON.parse(manifest) as { name: string }).name);
  } catch {
    return repoUrl;
  }
}
