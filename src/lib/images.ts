/**
 * Which images the optimizer of Next.js may load: our own, and those on hosts listed at build time
 * from the storage settings and `IMAGE_HOSTS` (`next.config.ts`). Authors can link a cover from anywhere, and those are shown as they are. An
 * open optimizer would fetch whatever address somebody puts into its URL.
 */
export const IMAGE_HOSTS = (process.env.NEXT_PUBLIC_IMAGE_HOSTS ?? "").split(",").filter(Boolean);

export function canOptimize(src: string) {
  if (/^\/(?!\/)/.test(src)) {
    return true;
  }
  return URL.canParse(src) && new URL(src).protocol === "https:" && IMAGE_HOSTS.includes(new URL(src).host);
}
