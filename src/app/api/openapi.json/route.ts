import document from "@/lib/openapi/openapi.json";
import { siteConfig } from "@/lib/seo";

export const dynamic = "force-dynamic";

/** Made by `pnpm openapi:generate`. Only the address of the site is added here. */
export const GET = () => Response.json({ ...document, servers: [{ url: siteConfig.url }] }, { headers: { "Cache-Control": "public, max-age=3600" } });
