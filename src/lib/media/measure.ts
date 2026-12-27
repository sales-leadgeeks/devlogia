import sharp from "sharp";

import { logger } from "@/lib/logger";
import { createBlurDataUrl, MAX_INPUT_PIXELS } from "@/lib/media/process";
import { prisma } from "@/lib/prisma";
import { readObject } from "@/lib/storage";

const BATCH = 200;

async function measure(path: string) {
  const buffer = await readObject(path);
  if (!buffer) {
    return null;
  }
  const { autoOrient, pageHeight } = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
  return { width: autoOrient.width, height: pageHeight ?? autoOrient.height, blurDataUrl: await createBlurDataUrl(buffer) };
}

/**
 * Finds out the size of images from before uploads were measured, so that pages do not jump while
 * they load. A file that is gone or broken gets the size 0, which means "unknown, do not ask again".
 */
export async function measureOldImages(budgetMs = 15_000): Promise<{ measured: number; unreadable: number }> {
  const deadline = Date.now() + budgetMs;
  const images = await prisma.media.findMany({
    where: { width: null, mimeType: { startsWith: "image/" } },
    orderBy: { createdAt: "desc" },
    take: BATCH,
    select: { id: true, path: true },
  });
  let [measured, unreadable] = [0, 0];
  for (const { id, path } of images) {
    if (Date.now() > deadline) {
      break;
    }
    const size = await measure(path).catch((error: unknown) => {
      logger.warn({ err: error, mediaId: id }, "Could not measure an image");
      return null;
    });
    // The person who owns it may have deleted it in the meantime.
    await prisma.media.updateMany({ where: { id }, data: size ?? { width: 0, height: 0 } });
    if (size) {
      measured += 1;
    } else {
      unreadable += 1;
    }
  }
  return { measured, unreadable };
}
