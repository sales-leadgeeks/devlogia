import { ImageResponse } from "next/og";

import { route } from "@/lib/api/handler";
import { logger } from "@/lib/logger";
import { readOgImageUrl } from "@/lib/og";
import { siteConfig } from "@/lib/seo";
import { formatDate } from "@/lib/utils";

const SIZE = { width: 1200, height: 630 };
/** Characters outside the built-in font are fetched from the internet. That must not hold up anybody. */
const TIMEOUT_MS = 5_000;
const MAX_KEPT = 30;

/** The last pictures, for sites without a CDN in front. */
const kept = new Map<string, ArrayBuffer>();

/** Emoji would be fetched from a server of another company. */
const withoutEmoji = (text: string) =>
  text
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\uFE0F\u200D]/gu, "")
    .replace(/\s+/g, " ")
    .trim();

function draw({ title, slug, tag, date }: NonNullable<ReturnType<typeof readOgImageUrl>>) {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 80px",
          background:
            "radial-gradient(circle at 18% 18%, rgba(56, 189, 248, 0.32), transparent 28%), radial-gradient(circle at 82% 22%, rgba(45, 212, 191, 0.22), transparent 30%), linear-gradient(135deg, #0f172a 0%, #1e293b 40%, #0b1120 100%)",
          color: "#e2e8f0",
          fontFamily: "'Inter', 'Segoe UI', sans-serif",
          position: "relative",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            position: "absolute",
            right: -130,
            top: -90,
            width: 430,
            height: 430,
            borderRadius: 430,
            border: "1px solid rgba(148, 163, 184, 0.22)",
            background: "rgba(15, 23, 42, 0.24)",
          }}
        />
        <div
          style={{
            position: "absolute",
            left: 80,
            bottom: 130,
            width: 180,
            height: 4,
            borderRadius: 999,
            background: "linear-gradient(90deg, #38bdf8, #2dd4bf)",
          }}
        />
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: 40, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase" }}>{siteConfig.name}</span>
          {slug ? (
            <span
              style={{
                fontSize: 24,
                color: "rgba(226, 232, 240, 0.7)",
                fontFeatureSettings: '"tnum"',
              }}
            >
              /blog/{slug}
            </span>
          ) : null}
        </header>
        <main style={{ display: "flex", flexDirection: "column", gap: 32 }}>
          <h1
            style={{
              fontSize: 88,
              lineHeight: 1.05,
              fontWeight: 700,
              letterSpacing: "-0.02em",
              margin: 0,
              maxWidth: "960px",
            }}
          >
            {withoutEmoji(title) || siteConfig.name}
          </h1>
        </main>
        <footer
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            fontSize: 26,
            color: "rgba(226, 232, 240, 0.8)",
          }}
        >
          <div style={{ display: "flex", gap: 24 }}>
            {tag ? (
              <span
                style={{
                  backgroundColor: "rgba(148, 163, 184, 0.15)",
                  borderRadius: 999,
                  padding: "8px 20px",
                  fontSize: 24,
                }}
              >
                #{withoutEmoji(tag)}
              </span>
            ) : null}
            {date ? <span>{formatDate(date)}</span> : null}
          </div>
          <span>{siteConfig.url.replace(/^https?:\/\//, "")}</span>
        </footer>
      </div>
    ),
    SIZE,
  );
}

const withDeadline = <T,>(work: Promise<T>) =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Not finished after ${TIMEOUT_MS} ms`)), TIMEOUT_MS);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });

const defaultImage = (request: Request) =>
  new Response(null, {
    status: 307,
    headers: { Location: new URL("/og-default.png", request.url).pathname, "Cache-Control": "public, max-age=300" },
  });

export const GET = route(
  { access: "public", rateLimit: { name: "og", limit: 60, windowMs: 60_000 }, requiresDatabase: false },
  async ({ request }) => {
    const wanted = readOgImageUrl(request.url);
    if (!wanted) {
      return defaultImage(request);
    }
    const key = new URL(request.url).search;
    let image = kept.get(key);
    if (!image) {
      try {
        image = await withDeadline(draw(wanted).arrayBuffer());
      } catch (error) {
        logger.error({ err: error }, "Could not draw a preview image");
        return defaultImage(request);
      }
      if (kept.size >= MAX_KEPT) {
        // The oldest entry comes first in a Map.
        kept.delete(kept.keys().next().value!);
      }
      kept.set(key, image);
    }
    return new Response(image, { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=31536000, immutable" } });
  },
);
