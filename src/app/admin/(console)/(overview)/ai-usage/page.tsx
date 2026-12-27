import type { Metadata } from "next";
import Link from "next/link";

import { AILimitForm } from "@/components/admin/AILimitForm";
import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { EmptyList } from "@/components/admin/list-controls";
import { PageHeader } from "@/components/admin/PageHeader";
import { BarList } from "@/components/charts/BarList";
import { TimeChart } from "@/components/charts/TimeChart";
import { canChangeLimit } from "@/lib/ai/budget";
import { aiConnections } from "@/lib/ai/config";
import { aiUsageReport } from "@/lib/ai/usage";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { isDatabaseEnabled } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({ title: "AI usage", description: "What AI is used for, by whom, and how much." });

const DAYS = 30;

const TASKS: Record<string, string> = {
  draft: "First drafts",
  continue: "Continued texts",
  rewrite_clarity: "Clearer versions",
  rewrite_concise: "Shorter versions",
  translate_en: "Translations into English",
  translate_id: "Translations into Indonesian",
  draft_from_sources: "Drafts from news",
  editorial_review: "Reviews",
  improve: "Improved sentences",
  seo: "Titles, summaries and tags",
  outline: "Outlines",
  // Recorded by earlier versions only.
  summary: "Summaries for readers",
  headlines: "Headlines",
  tone: "Checks of tone",
};

const number = new Intl.NumberFormat("en");
const requests = (count: number) => `${number.format(count)} ${count === 1 ? "request" : "requests"}`;

export default async function AIUsagePage() {
  const { user } = await requirePageAccess("ai:manage");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="AI usage unavailable" />;
  }
  const { settings, byDay, tasks, models, people, ...sum } = await aiUsageReport(DAYS);
  const [primary, ...fallbacks] = aiConnections();

  return (
    <div className="space-y-8">
      <PageHeader title="AI usage">
        {primary ? (
          <>
            Texts go to {primary.provider} ({primary.model}){fallbacks.length > 0 ? `, and to ${fallbacks.map(({ provider }) => provider).join(", then ")} when it does not answer` : ""}.{" "}
            {settings.isEnabled ? "" : "The tools are turned off in the settings. "}
          </>
        ) : (
          "No AI provider is configured, so nobody sees any AI tools. Set AI_PROVIDER and its key on the server to use them. "
        )}
        {can(user, "settings:manage") ? (
          <Link href="/admin/settings#ai" className="underline underline-offset-4">
            Settings
          </Link>
        ) : null}
      </PageHeader>

      {sum.requests === 0 ? (
        <EmptyList>Nobody used AI in the last {DAYS} days.</EmptyList>
      ) : (
        <>
          <div className="rounded-xl border border-border bg-card p-5">
            <TimeChart
              title={`Tokens per day: ${number.format(sum.tokens)} in ${requests(sum.requests)}`}
              unit="token"
              points={byDay.map(({ day, tokens }) => ({ day, value: tokens }))}
            />
          </div>
          <div className="grid gap-8 lg:grid-cols-2">
            {[
              { id: "tasks", title: "What for", rows: tasks.map((row) => ({ ...row, label: TASKS[row.name] ?? row.name })) },
              { id: "models", title: "Which model", rows: models.map((row) => ({ ...row, label: row.name === "null" ? "None (earlier versions)" : row.name })) },
            ].map(({ id, title, rows }) => (
              <section key={id} aria-labelledby={id} className="min-w-0 space-y-4">
                <h2 id={id} className="text-lg font-semibold">
                  {title}
                </h2>
                <BarList
                  emptyText="Nothing yet."
                  rows={rows.map(({ name, label, tokens, requests: count }) => ({
                    key: name,
                    label,
                    value: tokens,
                    text: number.format(tokens),
                    detail: requests(count),
                  }))}
                />
              </section>
            ))}
          </div>
        </>
      )}

      <section aria-labelledby="people" className="space-y-4">
        <div className="space-y-1">
          <h2 id="people" className="text-lg font-semibold">
            This month, per person
          </h2>
          <p className="text-sm text-muted-foreground">
            {settings.monthlyTokens === null ? "There is no general limit." : `Everybody may use ${number.format(settings.monthlyTokens)} tokens a month.`} A number here
            counts for one person instead; 0 turns AI off for them.
          </p>
        </div>
        <ul className="divide-y divide-border rounded-xl border border-border">
          {people.map((person) => {
            const limit = person.ownLimit ?? settings.monthlyTokens;
            return (
              <li key={person.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 p-4">
                <div className="min-w-0 space-y-0.5 text-sm">
                  <p className="truncate font-medium">{person.name}</p>
                  <p className="text-muted-foreground">
                    {number.format(person.used)} {limit === null ? "tokens" : `of ${number.format(limit)} tokens`}
                    {limit !== null && person.used >= limit ? <span className="font-medium text-foreground">, used up</span> : null}
                  </p>
                </div>
                {canChangeLimit(user, person) ? <AILimitForm userId={person.id} name={person.name} limit={person.ownLimit} siteLimit={settings.monthlyTokens} /> : null}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
