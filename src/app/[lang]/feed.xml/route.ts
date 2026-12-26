import { toLocale } from "@/i18n/config";
import { atomFeed, xmlResponse } from "@/lib/blog/feeds";

type Context = { readonly params: Promise<{ lang: string }> };

export async function GET(request: Request, { params }: Context) {
  return xmlResponse(request, await atomFeed(toLocale((await params).lang)), "application/atom+xml");
}
