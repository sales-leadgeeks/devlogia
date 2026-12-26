import type { Metadata } from "next";

import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { SeriesManager } from "@/components/admin/SeriesManager";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({ title: "Series", description: "Posts that belong together, in order." });

export default async function SeriesPage() {
  await requirePageAccess("series:manage");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Series unavailable" />;
  }
  const series = await prisma.series.findMany({
    orderBy: { title: "asc" },
    select: {
      id: true,
      slug: true,
      title: true,
      description: true,
      posts: {
        orderBy: [{ seriesPosition: { sort: "asc", nulls: "last" } }, { publishedAt: "asc" }],
        select: { id: true, title: true, status: true, seriesPosition: true },
      },
    },
  });
  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Series</h1>
        <p className="text-sm text-muted-foreground">
          Posts that belong together, in order. To start a series, enter its title in the settings of a post.
        </p>
      </header>
      <SeriesManager series={series} />
    </div>
  );
}
