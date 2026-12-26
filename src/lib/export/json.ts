import { prisma } from "@/lib/prisma";

const BATCH = 100;

type Row = { readonly id: string };
type Page = { readonly orderBy: { readonly id: "asc" }; readonly take: number; readonly cursor?: { readonly id: string }; readonly skip?: number };

const withRevisions = { revisions: { orderBy: { createdAt: "desc" }, take: 10 } } as const;

/** `published` is what the first version of this format had before pages got a status. */
const withPublished = <Item extends { readonly status: string }>(item: Item) => ({ ...item, published: item.status === "PUBLISHED" });

const TABLES: Record<string, (page: Page) => Promise<Row[]>> = {
  posts: (page) => prisma.post.findMany({ ...page, include: { tags: { include: { tag: true } }, translations: true, ...withRevisions } }),
  pages: async (page) =>
    (await prisma.page.findMany({ ...page, include: withRevisions })).map((row) => ({ ...withPublished(row), revisions: row.revisions.map(withPublished) })),
  comments: (page) => prisma.comment.findMany(page),
  media: (page) => prisma.media.findMany(page),
  tags: (page) => prisma.tag.findMany(page),
  series: (page) => prisma.series.findMany(page),
};

/** Every column of the content, written while it is read, so its size does not matter. */
async function* write() {
  yield `{\n"exportVersion": "1.0.0",\n"exportedAt": ${JSON.stringify(new Date().toISOString())},\n"system": "Devlogia CMS",\n"data": {`;
  const totals: Record<string, number> = {};
  for (const [index, [name, load]] of Object.entries(TABLES).entries()) {
    yield `${index > 0 ? "," : ""}\n${JSON.stringify(name)}: [`;
    totals[name] = 0;
    let after: string | undefined;
    for (;;) {
      const rows = await load({ orderBy: { id: "asc" }, take: BATCH, ...(after ? { cursor: { id: after }, skip: 1 } : {}) });
      for (const row of rows) {
        yield `${totals[name] > 0 ? "," : ""}\n${JSON.stringify(row)}`;
        totals[name] += 1;
      }
      if (rows.length < BATCH) {
        break;
      }
      after = rows[rows.length - 1].id;
    }
    yield "]";
  }
  yield `},\n"totals": ${JSON.stringify(totals)}\n}\n`;
}

export function exportJson(): ReadableStream<Uint8Array> {
  const parts = write();
  const encoder = new TextEncoder();
  return new ReadableStream({
    async pull(controller) {
      const { done, value } = await parts.next();
      if (done) {
        controller.close();
      } else {
        controller.enqueue(encoder.encode(value));
      }
    },
    cancel: () => void parts.return(undefined),
  });
}
