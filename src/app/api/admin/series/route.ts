import { route } from "@/lib/api/handler";
import { prisma } from "@/lib/prisma";

/** All series, for the suggestions in the editor and the overview. */
export const GET = route({ access: "series:view" }, async () => {
  const series = await prisma.series.findMany({
    orderBy: { title: "asc" },
    select: { id: true, slug: true, title: true, description: true, _count: { select: { posts: true } } },
  });
  return { series: series.map(({ _count, ...entry }) => ({ ...entry, postCount: _count.posts })) };
});
