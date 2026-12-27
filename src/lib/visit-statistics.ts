import { siteConfig } from "@/lib/seo";

/** A script of another company that counts visits. It loads only for visitors who allow it. */
export type StatisticsScript = {
  /** The name visitors see when they are asked. */
  readonly service: string;
  readonly src: string;
  readonly attributes: Readonly<Record<string, string>>;
};

/** What `ANALYTICS_PROVIDER` configures, or null when it is off or not complete. */
export function statisticsScript(env: Partial<Record<string, string>> = process.env): StatisticsScript | null {
  const read = (name: string) => env[name]?.trim() || null;
  const [src, domain] = [read("ANALYTICS_SCRIPT_URL"), read("ANALYTICS_DOMAIN")];
  switch (read("ANALYTICS_PROVIDER")?.toLowerCase()) {
    case "plausible":
      return {
        service: "Plausible",
        src: src ?? "https://plausible.io/js/script.js",
        attributes: { "data-domain": domain ?? new URL(siteConfig.url).hostname },
      };
    case "umami": {
      const websiteId = read("ANALYTICS_WEBSITE_ID");
      return src && websiteId
        ? { service: "Umami", src, attributes: { "data-website-id": websiteId, ...(domain ? { "data-domains": domain } : {}) } }
        : null;
    }
    default:
      return null;
  }
}
