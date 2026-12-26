import { z } from "zod";

import { badRequest, payloadTooLarge } from "@/lib/api/errors";
import { invalidInput, readBodyBytes, route } from "@/lib/api/handler";
import { logger } from "@/lib/logger";
import { storeMedia } from "@/lib/media/store";
import { DownloadError, downloadGuarded } from "@/lib/security/outbound-url";
import { getStorageConfig } from "@/lib/storage";

const importSchema = z.object({
  url: z.url({ protocol: /^https?$/, message: "Enter a valid http or https image URL" }).max(2048),
});

/** Room for multipart boundaries and headers around the file itself. */
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

type Incoming = { buffer: Buffer; name: string; imagesOnly: boolean; sourceUrl?: string };

async function importFromUrl(request: Request): Promise<Incoming> {
  const text = new TextDecoder().decode(await readBodyBytes(request, 8 * 1024));
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw badRequest("Request body must be valid JSON");
  }
  const parsed = importSchema.safeParse(json);
  if (!parsed.success) {
    throw invalidInput(parsed.error);
  }

  try {
    const { body, url } = await downloadGuarded(parsed.data.url, {
      maxBytes: getStorageConfig().maxFileSizeBytes,
      headers: { Accept: "image/avif,image/webp,image/*;q=0.8" },
    });
    return {
      buffer: body,
      name: decodeFileName(url.pathname.split("/").pop() ?? ""),
      imagesOnly: true,
      sourceUrl: url.origin + url.pathname,
    };
  } catch (error) {
    if (!(error instanceof DownloadError)) {
      throw error;
    }
    logger.warn({ reason: error.reason, host: new URL(parsed.data.url).host }, "Image import refused or failed");
    if (error.reason === "too_large") {
      throw payloadTooLarge("The image at that address is too large");
    }
    // One message for every other reason, so the endpoint cannot be used to probe the network.
    throw badRequest("Could not download an image from that address");
  }
}

function decodeFileName(name: string) {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

async function readUpload(request: Request): Promise<Incoming> {
  const bytes = await readBodyBytes(request, getStorageConfig().maxFileSizeBytes + MULTIPART_OVERHEAD_BYTES);
  const form = await new Response(bytes as BodyInit, {
    headers: { "Content-Type": request.headers.get("content-type") ?? "" },
  })
    .formData()
    .catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof Blob)) {
    throw badRequest("Send the file as multipart form data in a field named \"file\"");
  }

  return {
    buffer: Buffer.from(await file.arrayBuffer()),
    name: file instanceof File ? file.name : "",
    imagesOnly: false,
  };
}

export const POST = route(
  { access: "media:create", rateLimit: { name: "upload", limit: 60, windowMs: 10 * 60_000, by: "user" } },
  async ({ request, user }) => {
    const isJson = request.headers.get("content-type")?.includes("application/json") ?? false;
    const incoming = isJson ? await importFromUrl(request) : await readUpload(request);
    const { media, provider } = await storeMedia(incoming.buffer, { ownerId: user.id, ...incoming });

    return {
      success: true,
      files: [
        {
          id: media.id,
          url: media.publicUrl,
          path: media.path,
          mimeType: media.mimeType,
          sizeBytes: media.sizeBytes,
          checksum: media.checksum,
          alt: media.alt,
          width: media.width,
          height: media.height,
          createdAt: media.createdAt,
        },
      ],
      provider,
    };
  },
);
