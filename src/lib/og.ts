import { createHmac } from "node:crypto";

import { authSecret } from "@/lib/security/auth-secret";
import { safeEqual } from "@/lib/security/constant-time";
import { siteConfig } from "@/lib/seo";

type OgImageOptions = {
  readonly title: string;
  readonly slug?: string;
  readonly tags?: readonly string[];
  readonly publishedAt?: Date | string | null;
};

const sign = (params: URLSearchParams, secret: string) => createHmac("sha256", secret).update(`og:${params}`).digest("base64url").slice(0, 24);

/**
 * The address of a preview picture. Drawing one takes half a second of computing time and shows any
 * text under the name of the site, so only addresses that the site has signed itself are drawn.
 */
export function buildOgImageUrl({ title, slug, tags, publishedAt }: OgImageOptions) {
  const secret = authSecret();
  if (!secret) {
    return siteConfig.ogImage;
  }
  const params = new URLSearchParams({
    title: title.slice(0, 160),
    ...(slug ? { slug: slug.slice(0, 80) } : {}),
    ...(tags?.[0] ? { tag: tags[0].slice(0, 48) } : {}),
    ...(publishedAt ? { date: new Date(publishedAt).toISOString().slice(0, 10) } : {}),
  });
  params.set("s", sign(params, secret));
  return `${siteConfig.url}/api/og?${params}`;
}

/** What to draw, or null when the site did not make this address. */
export function readOgImageUrl(url: string) {
  const params = new URL(url).searchParams;
  const signature = params.get("s");
  params.delete("s");
  const secret = authSecret();
  if (!secret || !safeEqual(signature, sign(params, secret))) {
    return null;
  }
  return { title: params.get("title") ?? "", slug: params.get("slug"), tag: params.get("tag"), date: params.get("date") };
}
