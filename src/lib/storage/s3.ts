import { createHash, createHmac } from "node:crypto";

export type S3Config = {
  /** For example `https://s3.eu-central-1.amazonaws.com`, a MinIO URL or an R2 account URL. */
  readonly endpoint: string;
  readonly region: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  /** Base URL visitors load files from, such as a CDN. Defaults to the bucket's own URL. */
  readonly publicUrl: string;
};

const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string) => createHmac("sha256", key).update(data).digest();

/** RFC 3986 encoding, which AWS requires and `encodeURIComponent` does not fully do. */
const encode = (value: string) =>
  encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

type Signable = {
  readonly method: string;
  readonly url: URL;
  readonly headers: Record<string, string>;
  readonly payloadHash: string;
};

function canonicalQuery(url: URL) {
  return [...url.searchParams]
    .map(([key, value]) => `${encode(key)}=${encode(value)}`)
    .sort()
    .join("&");
}

/** AWS Signature Version 4. Exported for the test against the published AWS example. */
export function signature(request: Signable, config: Pick<S3Config, "region" | "secretAccessKey">, amzDate: string) {
  const names = Object.keys(request.headers).map((name) => name.toLowerCase()).sort();
  const byName = Object.fromEntries(Object.entries(request.headers).map(([key, value]) => [key.toLowerCase(), value.trim()]));
  const signedHeaders = names.join(";");
  const canonicalRequest = [
    request.method,
    request.url.pathname,
    canonicalQuery(request.url),
    ...names.map((name) => `${name}:${byName[name]}`),
    "",
    signedHeaders,
    request.payloadHash,
  ].join("\n");

  const date = amzDate.slice(0, 8);
  const scope = `${date}/${config.region}/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");
  const signingKey = ["s3", "aws4_request"].reduce(
    (key, part) => hmac(key, part),
    hmac(hmac(`AWS4${config.secretAccessKey}`, date), config.region),
  );
  return { scope, signedHeaders, signature: hmac(signingKey, stringToSign).toString("hex") };
}

const toAmzDate = (date: Date) => date.toISOString().replace(/[:-]|\.\d{3}/g, "");

/** Path-style URLs work with AWS, MinIO, R2 and every other S3-compatible service. */
function objectUrl(config: S3Config, key = "") {
  const path = [config.bucket, ...key.split("/")].filter(Boolean).map(encode).join("/");
  return new URL(`${config.endpoint.replace(/\/+$/, "")}/${path}`);
}

async function send(
  config: S3Config,
  method: string,
  url: URL,
  { body, headers = {} }: { body?: Uint8Array; headers?: Record<string, string> } = {},
) {
  const amzDate = toAmzDate(new Date());
  const payloadHash = sha256(body ?? "");
  const signed = { ...headers, host: url.host, "x-amz-content-sha256": payloadHash, "x-amz-date": amzDate };
  const auth = signature({ method, url, headers: signed, payloadHash }, config, amzDate);

  return fetch(url, {
    method,
    headers: {
      ...headers,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
      Authorization: `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${auth.scope}, SignedHeaders=${auth.signedHeaders}, Signature=${auth.signature}`,
    },
    body: body as BodyInit | undefined,
    signal: AbortSignal.timeout(30_000),
  });
}

async function expectOk(response: Response, action: string) {
  if (!response.ok) {
    const code = /<Code>([^<]+)<\/Code>/.exec(await response.text())?.[1];
    throw new Error(`S3 ${action} failed with status ${response.status}${code ? ` (${code})` : ""}`);
  }
  return response;
}

export const s3 = {
  async put(config: S3Config, key: string, body: Uint8Array, contentType: string) {
    await expectOk(
      await send(config, "PUT", objectUrl(config, key), {
        body,
        headers: { "content-type": contentType, "cache-control": "public, max-age=31536000, immutable" },
      }),
      "upload",
    );
  },

  async remove(config: S3Config, key: string) {
    const response = await send(config, "DELETE", objectUrl(config, key));
    if (response.status !== 404) {
      await expectOk(response, "delete");
    }
  },

  async get(config: S3Config, key: string) {
    const response = await send(config, "GET", objectUrl(config, key));
    return response.status === 404 ? null : Buffer.from(await (await expectOk(response, "download")).arrayBuffer());
  },

  async head(config: S3Config, key: string) {
    const response = await send(config, "HEAD", objectUrl(config, key));
    if (response.status === 404) {
      return null;
    }
    await expectOk(response, "head");
    return {
      size: Number(response.headers.get("content-length") ?? 0),
      updatedAt: response.headers.get("last-modified"),
    };
  },

  async checkBucket(config: S3Config) {
    await expectOk(await send(config, "HEAD", objectUrl(config)), "bucket check");
  },

  /** A temporary GET link for a private object. */
  presign(config: S3Config, key: string, expiresInSeconds: number, now = new Date()) {
    const amzDate = toAmzDate(now);
    const url = objectUrl(config, key);
    const scope = `${amzDate.slice(0, 8)}/${config.region}/s3/aws4_request`;
    url.searchParams.set("X-Amz-Algorithm", "AWS4-HMAC-SHA256");
    url.searchParams.set("X-Amz-Credential", `${config.accessKeyId}/${scope}`);
    url.searchParams.set("X-Amz-Date", amzDate);
    url.searchParams.set("X-Amz-Expires", String(expiresInSeconds));
    url.searchParams.set("X-Amz-SignedHeaders", "host");
    const signed = signature(
      { method: "GET", url, headers: { host: url.host }, payloadHash: "UNSIGNED-PAYLOAD" },
      config,
      amzDate,
    );
    url.searchParams.set("X-Amz-Signature", signed.signature);
    return url.toString();
  },

  publicUrl(config: S3Config, key: string) {
    if (!config.publicUrl) {
      return objectUrl(config, key).toString();
    }
    return `${config.publicUrl.replace(/\/+$/, "")}/${key.split("/").map(encode).join("/")}`;
  },
};
