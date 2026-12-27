import { Writable } from "node:stream";

const DEFAULT_ENDPOINT = "https://in.logtail.com";
const TIMEOUT_MS = 5_000;
/** Lines that wait while a request is on its way. When Logtail is down, older ones get lost, not the server's memory. */
const MAX_WAITING_BYTES = 1024 * 1024;

/** Sends log lines to Logtail (Better Stack). Lines that arrive during a request go together with the next one. */
export function logtailStream(token: string, endpoint: string = DEFAULT_ENDPOINT) {
  let hasFailed = false;

  async function send(lines: readonly Buffer[]) {
    try {
      const response = await fetch(endpoint || DEFAULT_ENDPOINT, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: `[${lines.map((line) => line.toString("utf8").trim()).join(",")}]`,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(`Logtail answered ${response.status}`);
      }
      hasFailed = false;
    } catch (error) {
      // Not with the logger, which would write here again. Once, not for every line.
      if (!hasFailed) {
        process.stderr.write(`Could not send logs to Logtail: ${(error as Error).message}\n`);
      }
      hasFailed = true;
    }
  }

  const stream = new Writable({
    highWaterMark: MAX_WAITING_BYTES,
    write: (line: Buffer, _encoding, done) => void send([line]).then(() => done()),
    writev: (lines, done) => void send(lines.map(({ chunk }) => chunk as Buffer)).then(() => done()),
  });
  return {
    write(line: string) {
      if (stream.writableLength < MAX_WAITING_BYTES) {
        stream.write(line);
      }
    },
  };
}
