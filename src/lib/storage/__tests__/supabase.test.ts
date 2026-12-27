// @vitest-environment node

import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { configureStorage, readObject, removeObject, storageHealthCheck, uploadBuffer } from "@/lib/storage";

const bucket = vi.hoisted(() => ({ upload: vi.fn(), download: vi.fn(), remove: vi.fn(), list: vi.fn(), getPublicUrl: vi.fn((path: string) => ({ data: { publicUrl: `https://cdn.example/${path}` } })) }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ storage: { from: () => bucket } }) }));

const file = { buffer: Buffer.from("image"), mimeType: "image/png", extension: "png" };

beforeEach(() => {
  configureStorage({ driver: "supabase", supabaseUrl: "https://project.supabase.example", supabaseSecretKey: "key", supabaseBucket: "media" });
  for (const method of [bucket.upload, bucket.download, bucket.remove, bucket.list]) {
    method.mockReset().mockResolvedValue({ data: null, error: null });
  }
});
afterEach(() => configureStorage({}));

test("files go to the bucket under a name nobody chose, and never replace another one", async () => {
  const result = await uploadBuffer({ ...file, extension: "p/n..g" });
  expect(result).toMatchObject({ provider: "supabase", sizeBytes: 5, publicUrl: `https://cdn.example/${result.path}` });
  expect(result.path).toMatch(/^uploads\/\d{4}-\d\d-\d\d\/[0-9a-f-]{36}\.png$/);
  expect(bucket.upload).toHaveBeenCalledWith(result.path, file.buffer, { contentType: "image/png", upsert: false });
});

test("a failed upload is an error, not a missing picture", async () => {
  bucket.upload.mockResolvedValue({ data: null, error: new Error("Bucket not found") });
  await expect(uploadBuffer(file)).rejects.toThrow("Bucket not found");
});

test("a file is read back, and one that is gone is null", async () => {
  bucket.download.mockResolvedValueOnce({ data: new Blob(["image"]), error: null });
  expect((await readObject("uploads/a.png"))?.toString()).toBe("image");
  expect(await readObject("uploads/gone.png")).toBeNull();
});

test("deleting never stands in the way", async () => {
  bucket.remove.mockResolvedValue({ data: null, error: new Error("No answer") });
  await expect(removeObject("uploads/a.png")).resolves.toBeUndefined();
  expect(bucket.remove).toHaveBeenCalledWith(["uploads/a.png"]);
});

test("the health check asks the bucket", async () => {
  expect(await storageHealthCheck()).toEqual({ provider: "supabase", status: "ok" });
  bucket.list.mockResolvedValue({ data: null, error: new Error("Invalid key") });
  expect(await storageHealthCheck()).toMatchObject({ provider: "supabase", status: "error" });
});
