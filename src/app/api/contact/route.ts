import { z } from "zod";

import { unavailable } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { contactAddress } from "@/lib/contact";
import { deliverEmailsSoon, queueEmail } from "@/lib/email";
import { prisma } from "@/lib/prisma";
import { siteConfig } from "@/lib/seo";
import { emailSchema } from "@/lib/validations/account";

const bodySchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: emailSchema,
  message: z.string().trim().min(10).max(5000),
  /** A field people cannot see. Programs fill it in. */
  website: z.string().max(200).optional(),
});

export const POST = route(
  { access: "public", body: bodySchema, rateLimit: { name: "contact", limit: 5, windowMs: 10 * 60_000 } },
  async ({ body: { name, email, message, website } }) => {
    const to = await contactAddress();
    if (!to) {
      throw unavailable("There is no contact form at the moment.");
    }
    if (!website) {
      await queueEmail(prisma, {
        kind: "contact",
        to,
        message: {
          subject: `Message from ${name}`,
          heading: `${name} wrote to you`,
          paragraphs: [message],
          footer: `Sent with the contact form of ${siteConfig.url}. Reply to this email to answer ${email}.`,
        },
        headers: { "Reply-To": email },
      });
      deliverEmailsSoon();
    }
    return { ok: true };
  },
);
