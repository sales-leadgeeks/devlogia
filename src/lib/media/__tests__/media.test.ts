// @vitest-environment node
import sharp from "sharp";
import { afterEach, describe, expect, test } from "vitest";

import { detectFileType } from "@/lib/media/file-type";
import { processUpload } from "@/lib/media/process";
import { configureStorage } from "@/lib/storage";

const bytes = (...parts: Array<string | number[]>) =>
  Buffer.concat(parts.map((part) => (typeof part === "string" ? Buffer.from(part, "latin1") : Buffer.from(part))));

afterEach(() => configureStorage({}));

describe("detectFileType", () => {
  test.each([
    ["image/jpeg", bytes([0xff, 0xd8, 0xff, 0xe0])],
    ["image/png", bytes([0x89], "PNG\r\n", [0x1a, 0x0a])],
    ["image/gif", bytes("GIF89a")],
    ["image/webp", bytes("RIFF", [0, 0, 0, 0], "WEBPVP8 ")],
    ["image/avif", bytes([0, 0, 0, 0x20], "ftypavif")],
    ["video/mp4", bytes([0, 0, 0, 0x20], "ftypisom")],
    ["video/quicktime", bytes([0, 0, 0, 0x20], "ftypqt  ")],
    ["video/webm", bytes([0x1a, 0x45, 0xdf, 0xa3], "....webm")],
    ["audio/mpeg", bytes("ID3", [3, 0])],
    ["audio/mpeg", bytes([0xff, 0xfb, 0x90, 0x64])],
    ["audio/wav", bytes("RIFF", [0, 0, 0, 0], "WAVEfmt ")],
    ["audio/ogg", bytes("OggS")],
    ["application/pdf", bytes("%PDF-1.7\n")],
    ["text/plain", Buffer.from("Halo, dunia. 日本語 too.")],
  ])("recognizes %s", (mimeType, buffer) => {
    expect(detectFileType(buffer)?.mimeType).toBe(mimeType);
  });

  test.each([
    ["SVG", '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],
    ["SVG with a prolog", '\n<?xml version="1.0"?><svg onload="alert(1)"/>'],
    ["HTML", "<!doctype html><script>alert(1)</script>"],
    ["HTML after a byte order mark", "\ufeff<html></html>"],
    ["a Windows program", "MZ\u0090\u0000\u0003"],
    ["a script that looks like HTML inside a WAV-less RIFF", "RIFF0000AVI "],
    ["nothing", ""],
  ])("rejects %s", (_name, content) => {
    expect(detectFileType(Buffer.from(content, "utf8"))).toBeNull();
  });
});

describe("processUpload", () => {
  const photo = () =>
    sharp({ create: { width: 40, height: 20, channels: 3, background: "#336699" } })
      .jpeg()
      .withExif({ IFD0: { Copyright: "Private Person" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "51/1 30/1 0/1" } })
      .withMetadata({ orientation: 6 });

  test("removes EXIF, including the location, and applies the rotation", async () => {
    const original = await photo().toBuffer();
    expect((await sharp(original).metadata()).exif).toBeDefined();

    const result = await processUpload(original);
    const metadata = await sharp(result.buffer).metadata();
    expect(metadata.exif).toBeUndefined();
    expect(metadata.orientation).toBeUndefined();
    expect(result).toMatchObject({ mimeType: "image/jpeg", extension: "jpg", width: 20, height: 40 });
  });

  test("drops a payload appended to a valid image", async () => {
    const polyglot = Buffer.concat([await photo().toBuffer(), Buffer.from("<script>alert(document.cookie)</script>")]);
    const { buffer } = await processUpload(polyglot);
    expect(buffer.includes("<script>")).toBe(false);
  });

  test("keeps animations and shrinks oversized images", async () => {
    const frame = (background: string) =>
      sharp({ create: { width: 10, height: 10, channels: 3, background } }).png().toBuffer();
    const gif = await sharp([await frame("#f00"), await frame("#0f0")], { join: { animated: true } }).gif().toBuffer();
    const animated = await processUpload(gif);
    expect((await sharp(animated.buffer, { animated: true }).metadata()).pages).toBe(2);
    expect(animated).toMatchObject({ width: 10, height: 10 });

    const wide = await sharp({ create: { width: 5000, height: 10, channels: 3, background: "#000" } }).png().toBuffer();
    expect((await processUpload(wide)).width).toBe(4096);
  });

  test("explains why a file is refused", async () => {
    await expect(processUpload(Buffer.from("<svg/>"))).rejects.toMatchObject({ status: 415 });
    await expect(processUpload(Buffer.alloc(0))).rejects.toMatchObject({ status: 422 });
    await expect(processUpload(Buffer.from("%PDF-1.7"), { imagesOnly: true })).rejects.toMatchObject({ status: 415 });
    // A PNG signature followed by garbage.
    await expect(processUpload(bytes([0x89], "PNG\r\n", [0x1a, 0x0a], "garbage"))).rejects.toMatchObject({ status: 422 });

    configureStorage({ maxFileSizeBytes: 4 });
    await expect(processUpload(Buffer.from("12345"))).rejects.toMatchObject({ status: 413 });
    configureStorage({ allowedMimeTypes: ["image/*"] });
    await expect(processUpload(Buffer.from("plain text"))).rejects.toMatchObject({ status: 415 });
  });

  test("refuses SVG even when the allowlist is wide open", async () => {
    configureStorage({ allowedMimeTypes: ["*"] });
    await expect(processUpload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).rejects.toMatchObject({ status: 415 });
  });
});
