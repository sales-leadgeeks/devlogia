import type { SubmissionStatus } from "@prisma/client";
import type { Metadata } from "next";

import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { CursorNav, EmptyList, FilterTabs } from "@/components/admin/list-controls";
import { PageHeader } from "@/components/admin/PageHeader";
import { SubmissionReview } from "@/components/devportal/SubmissionReview";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { listSubmissions } from "@/lib/devportal/submissions";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({ title: "Plugin submissions", description: "Plugins that wait for a decision." });

const TABS = { IN_REVIEW: "Waiting", DRAFT: "Changes requested", APPROVED: "Approved", REJECTED: "Rejected" } as const satisfies Record<SubmissionStatus, string>;
const isStatus = (value: string | undefined): value is SubmissionStatus => Object.hasOwn(TABS, value ?? "");

type PageProps = { readonly searchParams: Promise<{ status?: string; cursor?: string }> };

export default async function SubmissionsPage({ searchParams }: PageProps) {
  await requirePageAccess("submission:review");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Submissions unavailable" />;
  }
  const { status: wanted, cursor } = await searchParams;
  const status = isStatus(wanted) ? wanted : "IN_REVIEW";
  const [{ submissions, nextCursor }, groups] = await Promise.all([
    listSubmissions({ status, cursor, limit: 20 }),
    prisma.pluginSubmission.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  const href = (filters: Record<string, string>) => `/admin/submissions?${new URLSearchParams({ status, ...filters })}`;

  return (
    <div className="space-y-8">
      <PageHeader title="Plugin submissions">Developers send plugins from the developer portal. What you approve is in the catalogue for everybody.</PageHeader>
      <FilterTabs
        tabs={Object.entries(TABS).map(([value, label]) => ({
          href: `/admin/submissions?status=${value}`,
          label,
          count: groups.find((group) => group.status === value)?._count._all ?? 0,
          isCurrent: value === status,
        }))}
      />
      {submissions.length === 0 ? (
        <EmptyList>{status === "IN_REVIEW" ? "Nothing waits for a decision." : "Nothing here."}</EmptyList>
      ) : (
        <div className="space-y-4">
          {submissions.map((submission) => (
            <SubmissionReview key={`${submission.id}:${submission.updatedAt}`} submission={submission} />
          ))}
        </div>
      )}
      <CursorNav cursor={cursor ?? null} nextCursor={nextCursor} href={href} />
    </div>
  );
}
