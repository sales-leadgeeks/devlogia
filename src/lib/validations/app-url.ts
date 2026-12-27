import { z } from "zod";

import { siteConfig } from "@/lib/seo";

/**
 * A URL on this site. Checkout and onboarding hand these to another party to send the user back,
 * so accepting any origin would make them open redirects.
 */
export const sameSiteUrlSchema = z
  .url()
  .max(2048)
  .refine((value) => new URL(value).origin === new URL(siteConfig.url).origin, "Must be a URL on this site");
