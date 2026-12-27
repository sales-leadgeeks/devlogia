import { revalidateTag } from "next/cache";

import { notFound } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { recordAuditLog } from "@/lib/audit";
import { CONTENT_TAG } from "@/lib/cms/cache-tag";
import { prisma } from "@/lib/prisma";
import { idParams } from "@/lib/validations/common";
import { seriesSchema } from "@/lib/validations/series";

async function loadSeries(id: string) {
  const series = await prisma.series.findUnique({ where: { id }, select: { id: true, slug: true, title: true, description: true } });
  if (!series) {
    throw notFound("Series not found");
  }
  return series;
}

export const PATCH = route(
  { access: "series:manage", params: idParams, body: seriesSchema },
  async ({ user, params: { id }, body }) => {
    const before = await loadSeries(id);
    const series = await prisma.series.update({
      where: { id },
      data: { ...body, ...(body.description === "" ? { description: null } : {}) },
      select: { id: true, slug: true, title: true, description: true },
    });
    await recordAuditLog({ userId: user.id, action: "series:update", targetId: id, meta: { from: before.slug, to: series.slug } });
    revalidateTag(CONTENT_TAG, { expire: 0 });
    return { series };
  },
);

/** The posts stay. They only stop being part of the series. */
export const DELETE = route({ access: "series:manage", params: idParams }, async ({ user, params: { id } }) => {
  const series = await loadSeries(id);
  await prisma.series.delete({ where: { id } });
  await recordAuditLog({ userId: user.id, action: "series:delete", targetId: id, meta: { slug: series.slug, title: series.title } });
  revalidateTag(CONTENT_TAG, { expire: 0 });
  return { success: true };
});
