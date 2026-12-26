import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeAll, describe, expect, test } from "vitest";

import {
  configureStorage,
  createSignedUrl,
  getObjectMetadata,
  removeObject,
  activeStorageProvider,
  resolveLocalUpload,
  uploadBuffer,
} from "@/lib/storage";

let originalEnv: NodeJS.ProcessEnv;

beforeAll(() => {
  originalEnv = { ...process.env };
});

afterEach(async () => {
  process.env = { ...originalEnv };
  configureStorage({});
});

describe("storage", () => {
  test("uploadBuffer writes to stub directory with metadata", async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), "devlogia-storage-"));
    configureStorage({
      supabaseUrl: "",
      supabaseBucket: "",
      supabaseSecretKey: "",
      localUploadDir: tmpDir,
      maxFileSizeBytes: 1024,
      allowedMimeTypes: ["text/plain"],
    });

    const buffer = Buffer.from("hello world");
    const result = await uploadBuffer({ buffer, mimeType: "text/plain", extension: "txt" });

    expect(result.provider).toBe("stub");
    expect(result.mimeType).toBe("text/plain");
    expect(result.sizeBytes).toBe(buffer.byteLength);
    expect(result.publicUrl).toContain("/uploads/");

    const storedPath = path.join(tmpDir, result.path.replace(/^uploads\//, ""));
    const fileContent = await readFile(storedPath, "utf8");
    expect(fileContent).toBe("hello world");

    const metadata = await getObjectMetadata(result.path);
    expect(metadata?.name).toBe(path.basename(storedPath));
    expect("size" in (metadata ?? {})).toBe(true);
    expect((metadata as { size: number }).size).toBe(buffer.byteLength);

    const signedUrl = await createSignedUrl(result.path, 60);
    expect(signedUrl).toContain("/uploads/");

    await removeObject(result.path);
    await expect(stat(storedPath)).rejects.toThrow();

    await rm(tmpDir, { recursive: true, force: true });
  });
});

test("uploadBuffer rejects disallowed mime types", async () => {
  configureStorage({
    supabaseUrl: "",
    supabaseBucket: "",
    supabaseSecretKey: "",
    localUploadDir: path.join(os.tmpdir(), "devlogia-invalid"),
    allowedMimeTypes: ["image/png"],
    maxFileSizeBytes: 1024,
  });

  const buffer = Buffer.from("data");
  await expect(uploadBuffer({ buffer, mimeType: "text/plain", extension: "txt" })).rejects.toThrow(/not permitted/);
});

test("uploadBuffer enforces size limits", async () => {
  configureStorage({
    supabaseUrl: "",
    supabaseBucket: "",
    supabaseSecretKey: "",
    localUploadDir: path.join(os.tmpdir(), "devlogia-size"),
    allowedMimeTypes: ["text/plain"],
    maxFileSizeBytes: 4,
  });

  const buffer = Buffer.from("too large");
  await expect(uploadBuffer({ buffer, mimeType: "text/plain", extension: "txt" })).rejects.toThrow(/maximum size/);
});

const supabase = { supabaseUrl: "https://x.supabase.co", supabaseBucket: "media", supabaseSecretKey: "key" };
const s3 = { endpoint: "https://s3.test", region: "auto", bucket: "media", accessKeyId: "id", secretAccessKey: "key", publicUrl: "" };
const none = { supabaseUrl: "", supabaseBucket: "", supabaseSecretKey: "" };

test("picks the first configured provider unless STORAGE_DRIVER decides", () => {
  configureStorage({ ...none, driver: "" });
  expect(activeStorageProvider()).toBe("stub");
  configureStorage({ ...none, driver: "", s3 });
  expect(activeStorageProvider()).toBe("s3");
  configureStorage({ ...supabase, driver: "", s3 });
  expect(activeStorageProvider()).toBe("supabase");
  configureStorage({ ...supabase, driver: "s3", s3 });
  expect(activeStorageProvider()).toBe("s3");
  configureStorage({ ...supabase, driver: "local", s3 });
  expect(activeStorageProvider()).toBe("stub");
});

test("refuses an incomplete driver instead of switching to another one", () => {
  configureStorage({ ...none, driver: "supabase" });
  expect(() => activeStorageProvider()).toThrow(/SUPABASE_URL/);
  configureStorage({ ...none, driver: "s3", s3: { ...s3, secretAccessKey: "" } });
  expect(() => activeStorageProvider()).toThrow(/S3_SECRET_ACCESS_KEY/);
});

test("keeps local paths inside the upload directory", () => {
  configureStorage({ ...none, localUploadDir: "/srv/uploads" });
  expect(resolveLocalUpload("uploads/2026-01-01/a.png")).toBe("/srv/uploads/2026-01-01/a.png");
  for (const escape of ["../secret", "uploads/../../etc/passwd", "a/../../b", "", ".", "/etc/passwd/../../../etc/passwd"]) {
    expect(resolveLocalUpload(escape)).toBeNull();
  }
});
