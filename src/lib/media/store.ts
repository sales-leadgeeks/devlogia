import { badGateway, HttpError } from "@/lib/api/errors";
import { recordAuditLog } from "@/lib/audit";
import { altFromFileName } from "@/lib/media/alt";
import { processUpload } from "@/lib/media/process";
import { prisma } from "@/lib/prisma";
import { removeObject, uploadBuffer } from "@/lib/storage";

type StoreOptions = {
  readonly ownerId: string | null;
  /** For a first description of the image. */
  readonly name: string;
  readonly imagesOnly?: boolean;
  /** Where it was downloaded from, for the audit log. */
  readonly sourceUrl?: string;
};

/** Checks a file, stores it and adds it to the media library. */
export async function storeMedia(buffer: Buffer, { ownerId, name, imagesOnly = false, sourceUrl }: StoreOptions) {
  const file = await processUpload(buffer, { imagesOnly });
  let stored: Awaited<ReturnType<typeof uploadBuffer>>;
  try {
    stored = await uploadBuffer(file);
  } catch (error) {
    throw error instanceof HttpError ? error : badGateway("The file could not be stored. Try again.", { cause: error });
  }

  try {
    const { provider, ...columns } = stored;
    const media = await prisma.media.create({
      data: {
        ...columns,
        alt: altFromFileName(name).slice(0, 256) || null,
        width: file.width,
        height: file.height,
        blurDataUrl: file.blurDataUrl,
        ownerId,
      },
    });
    await recordAuditLog({
      userId: ownerId,
      action: "media:create",
      targetId: media.id,
      meta: { mimeType: media.mimeType, sizeBytes: media.sizeBytes, sourceUrl: sourceUrl ?? null },
    });
    return { media, provider };
  } catch (error) {
    // Without its row nobody could find or delete the object again.
    await removeObject(stored.path);
    throw error;
  }
}
