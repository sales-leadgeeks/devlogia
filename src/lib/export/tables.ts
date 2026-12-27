type Row = { readonly id: string };
export type Page = { readonly orderBy: { readonly id: "asc" }; readonly take: number; readonly cursor?: { readonly id: string }; readonly skip?: number };
export type Tables = Readonly<Record<string, (page: Page) => Promise<readonly Row[]>>>;

const BATCH = 100;

/** Writes tables as JSON while they are read, so their size does not matter. `head` comes first. */
export async function* writeTables(head: Readonly<Record<string, unknown>>, tables: Tables): AsyncGenerator<string> {
  const fields = Object.entries(head).map(([name, value]) => `${JSON.stringify(name)}: ${JSON.stringify(value)}`);
  yield `{\n${[...fields, '"data": {'].join(",\n")}`;
  const totals: Record<string, number> = {};
  for (const [index, [name, load]] of Object.entries(tables).entries()) {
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

export function toStream(parts: AsyncGenerator<string>): ReadableStream<Uint8Array> {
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
