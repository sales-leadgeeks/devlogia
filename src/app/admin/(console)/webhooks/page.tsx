import { WebhookDeliveryStatus } from "@prisma/client";
import type { Metadata } from "next";
import Link from "next/link";

import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { ReplayButton } from "@/components/admin/ReplayButton";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { LocalTime } from "@/components/ui/local-time";
import { listDeliveries, maskEndpoint, type WebhookDeliveryItem } from "@/lib/admin/webhooks";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";
import { webhookEndpoints } from "@/lib/webhooks";

export const metadata: Metadata = buildMetadata({
  title: "Webhooks",
  description: "Outgoing webhook deliveries and their results.",
});

type WebhooksPageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const STATUS = {
  PENDING: { label: "Waiting", variant: "warning" },
  DELIVERED: { label: "Delivered", variant: "success" },
  DEAD: { label: "Given up", variant: "danger" },
} as const;

function outcome(delivery: WebhookDeliveryItem) {
  const attempts = `${delivery.attempts} ${delivery.attempts === 1 ? "attempt" : "attempts"}`;
  if (delivery.status === "DELIVERED") {
    return `HTTP ${delivery.responseCode} in ${delivery.durationMs} ms, ${attempts}`;
  }
  return delivery.error ? `${delivery.error}, ${attempts}` : "Not sent yet";
}

export default async function WebhooksPage({ searchParams }: WebhooksPageProps) {
  const { user } = await requirePageAccess("webhook:view");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Webhooks unavailable" />;
  }

  const { status: rawStatus, cursor } = await searchParams;
  const status = Object.values(WebhookDeliveryStatus).find((value) => value === rawStatus);
  const [{ deliveries, nextCursor }, counts] = await Promise.all([
    listDeliveries({ status, cursor: typeof cursor === "string" ? cursor : null, limit: 25 }),
    prisma.webhookDelivery.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  const endpoints = webhookEndpoints();
  const isSigned = Boolean(process.env.WEBHOOKS_SIGNING_SECRET);
  const total = counts.reduce((sum, row) => sum + row._count._all, 0);
  const filters = [
    { value: undefined, label: "All", count: total },
    ...Object.values(WebhookDeliveryStatus).map((value) => ({
      value,
      label: STATUS[value].label,
      count: counts.find((row) => row.status === value)?._count._all ?? 0,
    })),
  ];

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Webhooks</h1>
        <p className="text-sm text-muted-foreground">
          Other systems hear about published and unpublished content. Failed deliveries are repeated with growing pauses.
        </p>
      </header>

      <section aria-labelledby="endpoints" className="rounded-xl border border-border p-4">
        <h2 id="endpoints" className="text-sm font-semibold">
          Endpoints
        </h2>
        {endpoints.length > 0 ? (
          <ul className="mt-2 space-y-1 font-mono text-xs">
            {endpoints.map((url) => (
              <li key={url}>{maskEndpoint(url)}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">
            None. List them in <code>WEBHOOKS_OUTBOUND_URLS</code> to start sending events.
          </p>
        )}
        {endpoints.length > 0 && !isSigned ? (
          <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">
            Nothing is sent because <code>WEBHOOKS_SIGNING_SECRET</code> is not set.
          </p>
        ) : null}
      </section>

      <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
        {filters.map(({ value, label, count }) => (
          <Link
            key={label}
            href={value ? `/admin/webhooks?status=${value}` : "/admin/webhooks"}
            aria-current={status === value ? "page" : undefined}
            className="rounded-full border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition hover:text-foreground aria-[current=page]:border-foreground aria-[current=page]:bg-foreground aria-[current=page]:text-background"
          >
            {label} ({count})
          </Link>
        ))}
      </nav>

      {deliveries.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-8 text-center text-muted-foreground">
          {status ? "No deliveries with this status." : "No deliveries yet. Publishing a post creates the first one."}
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {deliveries.map((delivery) => (
            <li key={delivery.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0 space-y-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  <Badge variant={STATUS[delivery.status].variant}>{STATUS[delivery.status].label}</Badge>
                  {delivery.event}
                </p>
                <p className="break-words text-xs text-muted-foreground">
                  <span className="font-mono">{delivery.endpoint}</span> · <LocalTime value={delivery.createdAt} /> ·{" "}
                  {outcome(delivery)}
                  {delivery.nextAttemptAt && delivery.attempts > 0 ? (
                    <>
                      , next <LocalTime value={delivery.nextAttemptAt} format="time" />
                    </>
                  ) : null}
                </p>
              </div>
              {can(user, "webhook:manage") ? <ReplayButton id={delivery.id} /> : null}
            </li>
          ))}
        </ul>
      )}

      {cursor || nextCursor ? (
        <div className="flex justify-between">
          {cursor ? (
            <Link href={status ? `?status=${status}` : "?"} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Newest
            </Link>
          ) : (
            <span />
          )}
          {nextCursor ? (
            <Link
              href={`?${new URLSearchParams({ ...(status ? { status } : {}), cursor: nextCursor })}`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Older
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
