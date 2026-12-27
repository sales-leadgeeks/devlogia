import sharp from "sharp";

import { payloadTooLarge, unprocessable, unsupportedMediaType } from "@/lib/api/errors";
import { detectFileType } from "@/lib/media/file-type";
import { getStorageConfig, isMimeAllowed } from "@/lib/storage";

export type ProcessedFile = {
  readonly buffer: Buffer;
  readonly mimeType: string;
  readonly extension: string;
  readonly width: number | null;
  readonly height: number | null;
  /** A tiny version as a data URL, shown while the image loads. */
  readonly blurDataUrl: string | null;
};

/** Longest edge kept. Larger originals only cost storage: nothing on the site shows more. */
const MAX_IMAGE_EDGE = 4096;
/** Refuses decompression bombs: a tiny file that expands to gigabytes of pixels. */
export const MAX_INPUT_PIXELS = 64_000_000;

/**
 * Re-encodes an image. The output holds only pixels, so EXIF (including GPS position), comments
 * and anything appended to the file are gone. Rotation from EXIF is applied first.
 */
async function reencodeImage(buffer: Buffer, mimeType: string) {
  const animated = mimeType === "image/gif" || mimeType === "image/webp";
  const image = sharp(buffer, { animated, limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" })
    .rotate()
    .resize({ width: MAX_IMAGE_EDGE, height: MAX_IMAGE_EDGE, fit: "inside", withoutEnlargement: true });

  switch (mimeType) {
    case "image/jpeg":
      image.jpeg({ quality: 85, mozjpeg: true });
      break;
    case "image/png":
      image.png({ compressionLevel: 9 });
      break;
    case "image/webp":
      image.webp({ quality: 85 });
      break;
    case "image/avif":
      image.avif({ quality: 60 });
      break;
    case "image/gif":
      image.gif();
      break;
    default:
      throw unsupportedMediaType("This image format is not supported");
  }

  try {
    const { data, info } = await image.toBuffer({ resolveWithObject: true });
    return { buffer: data, width: info.width, height: info.pageHeight ?? info.height };
  } catch (error) {
    throw unprocessable("The image is damaged or too large to process", { cause: error });
  }
}

/** About 16 pixels wide. The browser stretches and blurs it. */
export async function createBlurDataUrl(buffer: Buffer) {
  try {
    const tiny = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS })
      .resize({ width: 16, height: 16, fit: "inside" })
      .webp({ quality: 40 })
      .toBuffer();
    return `data:image/webp;base64,${tiny.toString("base64")}`;
  } catch {
    // Only decoration.
    return null;
  }
}

/**
 * Checks an upload by its content and returns the bytes to store. Throws an `HttpError` that
 * explains what is wrong with the file.
 */
export async function processUpload(buffer: Buffer, options: { imagesOnly?: boolean } = {}): Promise<ProcessedFile> {
  const config = getStorageConfig();
  if (buffer.byteLength === 0) {
    throw unprocessable("The file is empty");
  }
  if (buffer.byteLength > config.maxFileSizeBytes) {
    throw payloadTooLarge(`The file is larger than ${Math.round(config.maxFileSizeBytes / (1024 * 1024))} MB`);
  }

  const detected = detectFileType(buffer);
  const isImage = detected?.mimeType.startsWith("image/") ?? false;
  if (!detected || !isMimeAllowed(detected.mimeType, config.allowedMimeTypes) || (options.imagesOnly && !isImage)) {
    throw unsupportedMediaType(
      options.imagesOnly
        ? "Only JPEG, PNG, WebP, AVIF and GIF images are supported"
        : "This file type is not supported. SVG and HTML files are never accepted because they can run scripts.",
    );
  }

  if (!isImage) {
    return { ...detected, buffer, width: null, height: null, blurDataUrl: null };
  }
  const image = await reencodeImage(buffer, detected.mimeType);
  return { ...detected, ...image, blurDataUrl: await createBlurDataUrl(image.buffer) };
}
