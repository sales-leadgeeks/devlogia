import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "@playwright/test";

type LoggedEmail = { to: string; subject: string; text: string };

/** Waits for an email the app wrote to its log folder and returns the link in it. */
export async function linkFromEmail(to: string, subject: RegExp) {
  const directory = path.resolve(process.env.EMAIL_LOG_DIR ?? ".mail");
  let link: string | undefined;
  await expect
    .poll(async () => {
      const names = (await readdir(directory).catch(() => [])).filter((name) => name.endsWith(".json")).sort().reverse();
      for (const name of names) {
        const email = JSON.parse(await readFile(path.join(directory, name), "utf8")) as Partial<LoggedEmail>;
        if (email.to === to && subject.test(email.subject ?? "")) {
          link = /https?:\/\/\S+/.exec(email.text ?? "")?.[0];
          return link;
        }
      }
      return undefined;
    }, { timeout: 15_000 })
    .toBeTruthy();
  const { pathname, search } = new URL(link!);
  return pathname + search;
}
