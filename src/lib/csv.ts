type Cell = string | number | boolean | Date | null | undefined;

/**
 * One line of a CSV file. A text that starts like a formula gets an apostrophe in front, because
 * spreadsheets would run it: names and addresses come from strangers.
 */
export function csvLine(cells: readonly Cell[]) {
  return `${cells
    .map((cell) => {
      const text = cell instanceof Date ? cell.toISOString() : String(cell ?? "");
      const safe = typeof cell === "string" && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
      return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
    })
    .join(",")}\r\n`;
}

/** Sends a CSV file while it is being written, so its size does not matter. */
export function csvResponse(fileName: string, lines: AsyncIterable<readonly Cell[]>) {
  const encoder = new TextEncoder();
  const iterator = lines[Symbol.asyncIterator]();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      // Tells Excel that the file is UTF-8.
      controller.enqueue(encoder.encode("\uFEFF"));
    },
    async pull(controller) {
      const { done, value } = await iterator.next();
      if (done) {
        controller.close();
      } else {
        controller.enqueue(encoder.encode(csvLine(value)));
      }
    },
    cancel: () => void iterator.return?.(),
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileName}"`,
    },
  });
}
