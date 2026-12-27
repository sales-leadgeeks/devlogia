import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { logger } from "@/lib/logger";
import { s3, type S3Config } from "@/lib/storage/s3";

/** `stub` is the historical name of the local disk driver; it is stored in API responses. */
export type StorageProvider = "supabase" | "s3" | "stub";

export type UploadResult = {
  path: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
  publicUrl: string;
  provider: StorageProvider;
};

export type StorageConfig = {
  /** `STORAGE_DRIVER`. Empty picks the first fully configured one: Supabase, S3, then local disk. */
  driver: "" | "supabase" | "s3" | "local";
  supabaseUrl: string;
  supabaseBucket: string;
  supabaseSecretKey: string;
  s3: S3Config;
  localUploadDir: string;
  maxFileSizeBytes: number;
  allowedMimeTypes: string[];
};

function readDriver(): StorageConfig["driver"] {
  const value = (process.env.STORAGE_DRIVER ?? "").trim().toLowerCase();
  if (value === "" || value === "supabase" || value === "s3" || value === "local") {
    return value;
  }
  throw new Error(`STORAGE_DRIVER must be supabase, s3 or local (got "${value}")`);
}

const s3Region = process.env.S3_REGION || "us-east-1";

const defaultConfig: StorageConfig = {
  driver: readDriver(),
  supabaseUrl: process.env.SUPABASE_URL ?? "",
  supabaseBucket: process.env.SUPABASE_STORAGE_BUCKET ?? process.env.NEXT_PUBLIC_SUPABASE_BUCKET ?? "",
  supabaseSecretKey: process.env.SUPABASE_SECRET_KEY ?? "",
  s3: {
    endpoint: process.env.S3_ENDPOINT || `https://s3.${s3Region}.amazonaws.com`,
    region: s3Region,
    bucket: process.env.S3_BUCKET ?? "",
    accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "",
    publicUrl: process.env.S3_PUBLIC_URL ?? "",
  },
  localUploadDir: process.env.LOCAL_UPLOAD_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), "public", "uploads"),
  maxFileSizeBytes:
    Number.parseInt(process.env.SUPABASE_MAX_FILE_SIZE_MB ?? "10", 10) * 1024 * 1024 || 10 * 1024 * 1024,
  allowedMimeTypes: (process.env.SUPABASE_ALLOWED_MIME_TYPES ?? "image/*,video/*,audio/*,application/pdf,text/plain")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean),
};

let supabaseClient: SupabaseClient | null = null;
let cachedConfig = defaultConfig;

export function configureStorage(overrides: Partial<StorageConfig> = {}) {
  cachedConfig = { ...defaultConfig, ...overrides };
  supabaseClient = null;
}

export function getStorageConfig(): StorageConfig {
  return cachedConfig;
}

function isSupabaseConfigured({ supabaseUrl, supabaseBucket, supabaseSecretKey }: StorageConfig) {
  return Boolean(supabaseUrl && supabaseBucket && supabaseSecretKey);
}

function isS3Configured({ s3: config }: StorageConfig) {
  return Boolean(config.bucket && config.accessKeyId && config.secretAccessKey);
}

/** The driver in use. An explicitly chosen but incomplete driver is an error, never a silent switch. */
export function activeStorageProvider(): StorageProvider {
  const config = getStorageConfig();
  if (config.driver === "local") {
    return "stub";
  }
  if (config.driver === "supabase" && !isSupabaseConfigured(config)) {
    throw new Error("STORAGE_DRIVER=supabase needs SUPABASE_URL, SUPABASE_STORAGE_BUCKET and SUPABASE_SECRET_KEY");
  }
  if (config.driver === "s3" && !isS3Configured(config)) {
    throw new Error("STORAGE_DRIVER=s3 needs S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY");
  }
  if (config.driver) {
    return config.driver;
  }
  if (isSupabaseConfigured(config)) {
    return "supabase";
  }
  return isS3Configured(config) ? "s3" : "stub";
}

function supabaseBucket() {
  supabaseClient ??= createClient(cachedConfig.supabaseUrl, cachedConfig.supabaseSecretKey, {
    auth: { persistSession: false },
    global: { headers: { "X-Client-Info": "devlogia-storage" } },
  });
  return supabaseClient.storage.from(cachedConfig.supabaseBucket);
}

function buildObjectPath(extension: string) {
  const day = new Date().toISOString().slice(0, 10);
  return `uploads/${day}/${randomUUID()}.${extension.replace(/[^a-z0-9]/g, "") || "bin"}`;
}

/** Where the local driver keeps an object. Null when the path would leave the upload directory. */
export function resolveLocalUpload(objectPath: string) {
  const root = path.resolve(getStorageConfig().localUploadDir);
  const resolved = path.resolve(root, objectPath.replace(/^\/?uploads\//, ""));
  return resolved.startsWith(`${root}${path.sep}`) ? resolved : null;
}

function requireLocalUpload(objectPath: string) {
  const resolved = resolveLocalUpload(objectPath);
  if (!resolved) {
    throw new Error("Object path is outside the upload directory");
  }
  return resolved;
}

const localPublicUrl = (objectPath: string) => `/uploads/${objectPath.replace(/^uploads\//, "")}`;

export function isMimeAllowed(mimeType: string, allowed: readonly string[]) {
  const [type, subtype] = mimeType.toLowerCase().split("/");
  if (!type || !subtype) {
    return false;
  }

  return allowed.some((pattern) => {
    const [allowedType, allowedSubtype = "*"] = pattern.split("/");
    return (
      allowedType === "*" || (allowedType === type && (allowedSubtype === "*" || allowedSubtype === subtype))
    );
  });
}

export type UploadInput = {
  readonly buffer: Buffer;
  readonly mimeType: string;
  /** From the detected type, never from the client's file name. */
  readonly extension: string;
};

/** Stores a file that `processUpload` has already checked. Throws when the provider fails. */
export async function uploadBuffer({ buffer, mimeType, extension }: UploadInput): Promise<UploadResult> {
  const config = getStorageConfig();
  if (buffer.byteLength > config.maxFileSizeBytes) {
    throw new Error(`File exceeds maximum size of ${Math.round(config.maxFileSizeBytes / (1024 * 1024))}MB`);
  }
  if (!isMimeAllowed(mimeType, config.allowedMimeTypes)) {
    throw new Error(`Mime type ${mimeType} is not permitted`);
  }

  const provider = activeStorageProvider();
  const objectPath = buildObjectPath(extension);
  let publicUrl: string;

  if (provider === "supabase") {
    const bucket = supabaseBucket();
    const { error } = await bucket.upload(objectPath, buffer, { contentType: mimeType, upsert: false });
    if (error) {
      logger.error({ err: error, objectPath }, "Supabase upload failed");
      throw error;
    }
    publicUrl = bucket.getPublicUrl(objectPath).data.publicUrl;
  } else if (provider === "s3") {
    await s3.put(config.s3, objectPath, buffer, mimeType);
    publicUrl = s3.publicUrl(config.s3, objectPath);
  } else {
    const target = requireLocalUpload(objectPath);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, buffer);
    publicUrl = localPublicUrl(objectPath);
  }

  return {
    path: objectPath,
    mimeType,
    sizeBytes: buffer.byteLength,
    checksum: createHash("sha256").update(buffer).digest("hex"),
    publicUrl,
    provider,
  };
}

/** The bytes of a stored file, or null when it is gone. */
export async function readObject(objectPath: string): Promise<Buffer | null> {
  const provider = activeStorageProvider();
  if (provider === "supabase") {
    const { data } = await supabaseBucket().download(objectPath);
    return data && Buffer.from(await data.arrayBuffer());
  }
  if (provider === "s3") {
    return s3.get(getStorageConfig().s3, objectPath);
  }
  return readFile(requireLocalUpload(objectPath)).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") {
      return null;
    }
    throw error;
  });
}

/** Best effort: a leftover object costs storage, while a failed delete would block the user. */
export async function removeObject(objectPath: string) {
  if (!objectPath) {
    return;
  }

  try {
    const provider = activeStorageProvider();
    if (provider === "supabase") {
      const { error } = await supabaseBucket().remove([objectPath]);
      if (error) {
        throw error;
      }
    } else if (provider === "s3") {
      await s3.remove(getStorageConfig().s3, objectPath);
    } else {
      await rm(requireLocalUpload(objectPath), { force: true });
    }
  } catch (error) {
    logger.warn({ err: error, objectPath }, "Failed to remove stored object");
  }
}

export async function createSignedUrl(objectPath: string, expiresInSeconds: number) {
  if (!objectPath) {
    throw new Error("Object path is required");
  }

  const provider = activeStorageProvider();
  if (provider === "supabase") {
    const { data, error } = await supabaseBucket().createSignedUrl(objectPath, expiresInSeconds);
    if (error) {
      throw error;
    }
    return data.signedUrl;
  }
  if (provider === "s3") {
    return s3.presign(getStorageConfig().s3, objectPath, expiresInSeconds);
  }
  // Local files are public, so the plain URL is all there is.
  return localPublicUrl(objectPath);
}

export async function getObjectMetadata(objectPath: string) {
  if (!objectPath) {
    throw new Error("Object path is required");
  }

  const provider = activeStorageProvider();
  if (provider === "supabase") {
    const name = path.posix.basename(objectPath);
    const { data, error } = await supabaseBucket().list(path.posix.dirname(objectPath), { search: name, limit: 1 });
    if (error) {
      throw error;
    }
    return data.find((entry) => entry.name === name) ?? null;
  }
  if (provider === "s3") {
    const head = await s3.head(getStorageConfig().s3, objectPath);
    return head && { name: path.posix.basename(objectPath), size: head.size, updated_at: head.updatedAt };
  }

  const target = requireLocalUpload(objectPath);
  try {
    const fileStat = await stat(target);
    return { name: path.basename(target), size: fileStat.size, updated_at: fileStat.mtime.toISOString() };
  } catch (error) {
    logger.warn({ err: error, objectPath }, "Failed to read local metadata");
    return null;
  }
}

export type StorageHealthStatus =
  | { provider: StorageProvider; status: "ok" }
  | { provider: StorageProvider; status: "error"; error: Error };

export async function storageHealthCheck(): Promise<StorageHealthStatus> {
  let provider: StorageProvider = "stub";
  try {
    provider = activeStorageProvider();
    if (provider === "supabase") {
      const { error } = await supabaseBucket().list("", { limit: 1 });
      if (error) {
        throw error;
      }
    } else if (provider === "s3") {
      await s3.checkBucket(getStorageConfig().s3);
    } else {
      await mkdir(getStorageConfig().localUploadDir, { recursive: true });
    }
    return { provider, status: "ok" };
  } catch (error) {
    const normalized = error instanceof Error ? error : new Error(String(error));
    logger.error({ err: normalized, provider }, "Storage health check failed");
    return { provider, status: "error", error: normalized };
  }
}
