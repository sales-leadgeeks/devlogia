import { toLocale } from "@/i18n/config";
import { rssFeed, xmlResponse } from "@/lib/blog/feeds";

type Context = { readonly params: Promise<{ lang: string }> };

export async function GET(request: Request, { params }: Context) {
  return xmlResponse(request, await rssFeed(toLocale((await params).lang)), "application/rss+xml");
}
