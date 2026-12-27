import sharp from "sharp";
import { expect, test, vi } from "vitest";

import { measureOldImages } from "@/lib/media/measure";

import { prisma, unique } from "./helpers/fixtures";

const files = new Map<string, Buffer>();
vi.mock("@/lib/storage", async (original) => ({
  ...(await original<typeof import("@/lib/storage")>()),
  readObject: async (path: string) => files.get(path) ?? null,
}));

async function image(buffer: Buffer | null, fields: object = {}) {
  const path = `${unique("image")}.jpg`;
  if (buffer) {
    files.set(path, buffer);
  }
  return prisma.media.create({ data: { path, mimeType: "image/jpeg", sizeBytes: 1, checksum: "x", publicUrl: `/uploads/${path}`, ...fields } });
}
const find = (id: string) => prisma.media.findUniqueOrThrow({ where: { id }, select: { width: true, height: true, blurDataUrl: true } });

test("old images get their size and preview, turned the way browsers show them", async () => {
  // Orientation 6 means: turn it by 90 degrees.
  const photo = await sharp({ create: { width: 60, height: 40, channels: 3, background: "red" } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const [old, gone, broken, pdf, known] = await Promise.all([
    image(photo),
    image(null),
    image(Buffer.from("not an image")),
    image(photo, { mimeType: "application/pdf" }),
    image(photo, { width: 1, height: 1 }),
  ]);
  const { measured, unreadable } = await measureOldImages();
  expect(measured).toBeGreaterThanOrEqual(1);
  expect(unreadable).toBeGreaterThanOrEqual(2);
  expect(await find(old.id)).toMatchObject({ width: 40, height: 60, blurDataUrl: expect.stringMatching(/^data:image\/webp/) });
  expect(await find(gone.id)).toMatchObject({ width: 0, height: 0 });
  expect(await find(broken.id)).toMatchObject({ width: 0, height: 0 });
  expect(await find(pdf.id)).toMatchObject({ width: null });
  expect(await find(known.id)).toMatchObject({ width: 1, blurDataUrl: null });
});
