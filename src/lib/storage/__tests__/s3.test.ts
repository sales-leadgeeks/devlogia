// @vitest-environment node
import { afterEach, describe, expect, test, vi } from "vitest";

import { s3, signature } from "@/lib/storage/s3";

// Credentials, requests and signatures from the AWS Signature Version 4 documentation examples.
const example = {
  endpoint: "https://examplebucket.s3.amazonaws.com",
  region: "us-east-1",
  bucket: "",
  accessKeyId: "AKIAIOSFODNN7EXAMPLE",
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
  publicUrl: "",
};
const EMPTY = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("signature version 4", () => {
  test("matches the published GET object example", () => {
    const result = signature(
      {
        method: "GET",
        url: new URL("https://examplebucket.s3.amazonaws.com/test.txt"),
        headers: {
          Host: "examplebucket.s3.amazonaws.com",
          Range: "bytes=0-9",
          "x-amz-content-sha256": EMPTY,
          "x-amz-date": "20130524T000000Z",
        },
        payloadHash: EMPTY,
      },
      example,
      "20130524T000000Z",
    );
    expect(result.signedHeaders).toBe("host;range;x-amz-content-sha256;x-amz-date");
    expect(result.signature).toBe("f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41");
  });

  test("matches the published presigned URL example", () => {
    const url = new URL(s3.presign(example, "test.txt", 86400, new Date("2013-05-24T00:00:00Z")));
    expect(url.searchParams.get("X-Amz-Signature")).toBe(
      "aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
    );
  });
});

describe("requests", () => {
  const config = { ...example, endpoint: "https://s3.test/", bucket: "media" };

  test("puts objects path-style, signed, and reports the provider's error code only", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await s3.put(config, "uploads/a b.png", new Uint8Array([1]), "image/png");

    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit & { headers: Record<string, string> }];
    expect(url.toString()).toBe("https://s3.test/media/uploads/a%20b.png");
    expect(init.headers.Authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE\/\d{8}\/us-east-1\/s3\/aws4_request, SignedHeaders=cache-control;content-type;host;/,
    );

    vi.stubGlobal("fetch", async () => new Response("<Error><Code>AccessDenied</Code><Key>x</Key></Error>", { status: 403 }));
    await expect(s3.put(config, "x", new Uint8Array(), "image/png")).rejects.toThrow("S3 upload failed with status 403 (AccessDenied)");
  });

  test("treats a missing object as already deleted", async () => {
    vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
    await expect(s3.remove(config, "gone")).resolves.toBeUndefined();
    await expect(s3.head(config, "gone")).resolves.toBeNull();
    await expect(s3.checkBucket(config)).rejects.toThrow(/404/);
  });

  test("builds public URLs from the CDN base when there is one", () => {
    expect(s3.publicUrl(config, "uploads/a.png")).toBe("https://s3.test/media/uploads/a.png");
    expect(s3.publicUrl({ ...config, publicUrl: "https://cdn.test/" }, "uploads/a.png")).toBe("https://cdn.test/uploads/a.png");
  });
});
