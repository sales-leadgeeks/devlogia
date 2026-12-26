import { randomBytes } from "node:crypto";

import { z } from "zod";

import { unauthorized } from "@/lib/api/errors";
import { route } from "@/lib/api/handler";
import { parseRateLimit } from "@/lib/ratelimit";
import { API_KEY_SCOPES } from "@/lib/security/api-key-scopes";
import { safeEqual } from "@/lib/security/constant-time";

const TOKEN_LIFETIME_MS = 60 * 60_000;

export const POST = route(
  {
    access: "optional",
    body: z.object({ scopes: z.array(z.enum(API_KEY_SCOPES)).max(API_KEY_SCOPES.length).default([]) }),
    rateLimit: {
      name: "devportal-token",
      limit: parseRateLimit(process.env.DEVPORTAL_RATE_LIMIT_RPM, 120),
      windowMs: 60_000,
      by: "user",
    },
    requiresDatabase: false,
  },
  ({ request, body }) => {
    const presented = request.headers.get("x-devportal-sandbox-key");
    if (process.env.DEVPORTAL_SANDBOX_API_KEY && presented && !safeEqual(presented, process.env.DEVPORTAL_SANDBOX_API_KEY)) {
      throw unauthorized("Invalid sandbox key");
    }
    return {
      token: randomBytes(24).toString("hex"),
      expiresAt: new Date(Date.now() + TOKEN_LIFETIME_MS).toISOString(),
      scopes: body.scopes,
    };
  },
);
