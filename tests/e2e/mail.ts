import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "@playwright/test";

type LoggedEmail = { to: string; subject: string; text: string };

/** Waits for an email the app wrote to its log folder and returns the first link in it, or the first to `target`. */
export async function linkFromEmail(to: string, subject: RegExp, target = "/") {
  const directory = path.resolve(process.env.EMAIL_LOG_DIR ?? ".mail");
  let link: string | undefined;
  await expect
    .poll(async () => {
      const names = (await readdir(directory).catch(() => [])).filter((name) => name.endsWith(".json")).sort().reverse();
      for (const name of names) {
        const email = JSON.parse(await readFile(path.join(directory, name), "utf8")) as Partial<LoggedEmail>;
        if (email.to === to && subject.test(email.subject ?? "")) {
          link = email.text?.match(/https?:\/\/\S+/g)?.find((url) => new URL(url).pathname.startsWith(target));
          return link;
        }
      }
      return undefined;
    }, { timeout: 15_000 })
    .toBeTruthy();
  const { pathname, search } = new URL(link!);
  return pathname + search;
}
