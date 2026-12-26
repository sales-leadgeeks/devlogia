import { lookup as dnsLookup, type LookupAddress, type LookupOptions } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";

/**
 * Outbound request guard for server-side fetches to user-supplied URLs (SSRF).
 *
 * Two layers:
 * 1. `validateOutboundUrl` - scheme allowlist plus a pre-flight DNS check, so
 *    obviously bad targets get a clear 400.
 * 2. `sendGuardedRequest` - performs the request with `http`/`https.request` and a
 *    `lookup` hook that classifies the address actually used for the connection,
 *    which closes the DNS-rebinding window between check and connect. Redirects
 *    are never followed.
 *
 * `downloadGuarded` builds on both for fetching files: it re-validates every redirect
 * and enforces a size and time limit while streaming.
 */

const blockList = new BlockList();

// IPv4. BlockList also matches IPv4-mapped IPv6 (`::ffff:a.b.c.d`) against these.
blockList.addSubnet("0.0.0.0", 8, "ipv4"); // "this network" / unspecified
blockList.addSubnet("10.0.0.0", 8, "ipv4"); // private
blockList.addSubnet("100.64.0.0", 10, "ipv4"); // carrier-grade NAT
blockList.addSubnet("127.0.0.0", 8, "ipv4"); // loopback
blockList.addSubnet("169.254.0.0", 16, "ipv4"); // link-local / cloud metadata
blockList.addSubnet("172.16.0.0", 12, "ipv4"); // private
blockList.addSubnet("192.0.0.0", 24, "ipv4"); // IETF protocol assignments
blockList.addSubnet("192.0.2.0", 24, "ipv4"); // documentation
blockList.addSubnet("192.88.99.0", 24, "ipv4"); // 6to4 relay
blockList.addSubnet("192.168.0.0", 16, "ipv4"); // private
blockList.addSubnet("198.18.0.0", 15, "ipv4"); // benchmarking
blockList.addSubnet("198.51.100.0", 24, "ipv4"); // documentation
blockList.addSubnet("203.0.113.0", 24, "ipv4"); // documentation
blockList.addSubnet("224.0.0.0", 4, "ipv4"); // multicast
blockList.addSubnet("240.0.0.0", 4, "ipv4"); // reserved, including broadcast

// IPv6.
blockList.addSubnet("::", 96, "ipv6"); // unspecified, loopback, IPv4-compatible
blockList.addSubnet("64:ff9b::", 96, "ipv6"); // NAT64 (can embed internal IPv4)
blockList.addSubnet("64:ff9b:1::", 48, "ipv6"); // local-use NAT64
blockList.addSubnet("100::", 64, "ipv6"); // discard-only
blockList.addSubnet("2001::", 32, "ipv6"); // Teredo (embeds IPv4)
blockList.addSubnet("2001:db8::", 32, "ipv6"); // documentation
blockList.addSubnet("2002::", 16, "ipv6"); // 6to4 (embeds IPv4)
blockList.addSubnet("fc00::", 7, "ipv6"); // unique local
blockList.addSubnet("fe80::", 10, "ipv6"); // link-local
blockList.addSubnet("fec0::", 10, "ipv6"); // site-local (deprecated)
blockList.addSubnet("ff00::", 8, "ipv6"); // multicast

function normalizeAddress(address: string) {
  let value = address.trim();
  if (value.startsWith("[") && value.endsWith("]")) {
    value = value.slice(1, -1);
  }
  const zoneIndex = value.indexOf("%");
  if (zoneIndex !== -1) {
    value = value.slice(0, zoneIndex);
  }
  return value;
}

/** True when `address` must not be contacted. Anything that is not a valid IP is blocked. */
export function isBlockedAddress(address: string): boolean {
  const normalized = normalizeAddress(address);
  const family = isIP(normalized);
  if (family === 4) {
    return blockList.check(normalized, "ipv4");
  }
  if (family === 6) {
    return blockList.check(normalized, "ipv6");
  }
  return true;
}

export type OutboundUrlRejection = "invalid_url" | "protocol_not_allowed" | "host_not_allowed" | "host_unresolvable";

export type OutboundUrlValidation = { ok: true; url: URL } | { ok: false; reason: OutboundUrlRejection };

export type ResolveAll = (hostname: string) => Promise<LookupAddress[]>;

const defaultResolveAll: ResolveAll = (hostname) =>
  new Promise((resolve, reject) => {
    dnsLookup(hostname, { all: true }, (error, addresses) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(addresses);
    });
  });

/** Hostname as used for DNS/connect (brackets stripped from IPv6 literals). */
function connectHostname(url: URL) {
  return normalizeAddress(url.hostname);
}

export async function validateOutboundUrl(
  raw: string,
  resolveAll: ResolveAll = defaultResolveAll,
): Promise<OutboundUrlValidation> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: "invalid_url" };
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, reason: "protocol_not_allowed" };
  }

  const hostname = connectHostname(url);
  if (!hostname) {
    return { ok: false, reason: "invalid_url" };
  }

  if (isIP(hostname)) {
    return isBlockedAddress(hostname) ? { ok: false, reason: "host_not_allowed" } : { ok: true, url };
  }

  let addresses: LookupAddress[];
  try {
    addresses = await resolveAll(hostname);
  } catch {
    return { ok: false, reason: "host_unresolvable" };
  }

  if (addresses.length === 0) {
    return { ok: false, reason: "host_unresolvable" };
  }

  if (addresses.some((entry) => isBlockedAddress(entry.address))) {
    return { ok: false, reason: "host_not_allowed" };
  }

  return { ok: true, url };
}

export class OutboundAddressBlockedError extends Error {
  readonly code = "EOUTBOUNDBLOCKED";

  constructor(hostname: string) {
    super(`Outbound connection to ${hostname} is not allowed`);
    this.name = "OutboundAddressBlockedError";
  }
}

type RawLookup = (
  hostname: string,
  options: LookupOptions & { all: true },
  callback: (error: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void,
) => void;

const defaultRawLookup: RawLookup = (hostname, options, callback) => dnsLookup(hostname, options, callback);

/**
 * `lookup` hook for `net`/`http`/`https` that rejects the connection when any
 * resolved address is blocked. Supports both the single-address and `all: true`
 * callback forms (Node uses `all: true` with `autoSelectFamily`).
 */
export function createGuardedLookup(rawLookup: RawLookup = defaultRawLookup): LookupFunction {
  return (hostname, options, callback) => {
    rawLookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) {
        callback(error, "", undefined);
        return;
      }

      if (!addresses || addresses.length === 0) {
        const notFound: NodeJS.ErrnoException = new Error(`No addresses found for ${hostname}`);
        notFound.code = "ENOTFOUND";
        callback(notFound, "", undefined);
        return;
      }

      if (addresses.some((entry) => isBlockedAddress(entry.address))) {
        callback(new OutboundAddressBlockedError(hostname), "", undefined);
        return;
      }

      if (options.all) {
        callback(null, addresses);
        return;
      }

      const [first] = addresses;
      callback(null, first.address, first.family);
    });
  };
}

export type GuardedRequestInit = {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
  /** Maximum response bytes buffered; the rest is discarded. Default 64 KiB. */
  maxResponseBytes?: number;
  lookup?: LookupFunction;
};

export type GuardedResponse = {
  status: number;
  body: string;
};

/**
 * Sends one HTTP(S) request without following redirects, re-checking the
 * connect address through the guarded `lookup` hook. Rejects with
 * `OutboundAddressBlockedError` when the target resolves to a blocked address.
 */
export function sendGuardedRequest(url: URL, init: GuardedRequestInit = {}): Promise<GuardedResponse> {
  const hostname = connectHostname(url);
  // Node skips `lookup` for IP literals, so classify them here.
  if (isIP(hostname) && isBlockedAddress(hostname)) {
    return Promise.reject(new OutboundAddressBlockedError(hostname));
  }

  const transport = url.protocol === "https:" ? https : url.protocol === "http:" ? http : null;
  if (!transport) {
    return Promise.reject(new Error(`Unsupported protocol ${url.protocol}`));
  }

  const maxBytes = init.maxResponseBytes ?? 64 * 1024;

  return new Promise<GuardedResponse>((resolve, reject) => {
    const request = transport.request(
      url,
      {
        method: init.method ?? "GET",
        headers: init.headers,
        signal: init.signal,
        lookup: init.lookup ?? createGuardedLookup(),
      },
      (response) => {
        const chunks: Buffer[] = [];
        let received = 0;
        response.on("data", (chunk: Buffer) => {
          if (received >= maxBytes) {
            return;
          }
          const slice = chunk.subarray(0, maxBytes - received);
          chunks.push(slice);
          received += slice.length;
        });
        response.on("end", () => {
          resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") });
        });
        response.on("error", reject);
      },
    );

    request.on("error", reject);
    if (init.body !== undefined) {
      request.write(init.body);
    }
    request.end();
  });
}

export type DownloadFailure =
  | "not_allowed"
  | "unreachable"
  | "timeout"
  | "too_large"
  | "too_many_redirects"
  | "bad_status";

/**
 * `reason` is for logs and for choosing a status code. Do not show callers the difference between
 * `not_allowed` and `unreachable`: it would let them map the internal network.
 */
export class DownloadError extends Error {
  constructor(
    readonly reason: DownloadFailure,
    options?: ErrorOptions,
  ) {
    super(`Download failed: ${reason}`, options);
    this.name = "DownloadError";
  }
}

export type DownloadOptions = {
  readonly maxBytes: number;
  /** For the whole download, redirects included. Default 15 s. */
  readonly timeoutMs?: number;
  readonly maxRedirects?: number;
  readonly headers?: Record<string, string>;
  readonly resolveAll?: ResolveAll;
  readonly lookup?: LookupFunction;
};

type Hop = { redirectTo: URL } | { body: Buffer; contentType: string };

function downloadHop(url: URL, options: DownloadOptions, signal: AbortSignal): Promise<Hop> {
  const transport = url.protocol === "https:" ? https : http;

  return new Promise<Hop>((resolve, reject) => {
    const request = transport.request(
      url,
      {
        method: "GET",
        // Identity, so the size limit applies to the bytes that are actually kept.
        headers: { "Accept-Encoding": "identity", "User-Agent": "Devlogia/1.0", ...options.headers },
        signal,
        lookup: options.lookup ?? createGuardedLookup(),
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const fail = (error: DownloadError) => {
          response.destroy();
          reject(error);
        };

        if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
          response.destroy();
          try {
            resolve({ redirectTo: new URL(response.headers.location, url) });
          } catch (error) {
            reject(new DownloadError("bad_status", { cause: error }));
          }
          return;
        }
        if (status < 200 || status >= 300) {
          fail(new DownloadError("bad_status"));
          return;
        }
        if (Number(response.headers["content-length"]) > options.maxBytes) {
          fail(new DownloadError("too_large"));
          return;
        }

        const chunks: Buffer[] = [];
        let received = 0;
        response.on("data", (chunk: Buffer) => {
          received += chunk.length;
          if (received > options.maxBytes) {
            fail(new DownloadError("too_large"));
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () => {
          resolve({ body: Buffer.concat(chunks), contentType: response.headers["content-type"] ?? "" });
        });
        response.on("error", reject);
      },
    );
    request.on("error", reject);
    request.end();
  });
}

/**
 * Downloads a file from a user-supplied URL. Every hop, redirects included, passes the same
 * scheme, address and DNS-rebinding checks. Rejects with `DownloadError`.
 */
export async function downloadGuarded(rawUrl: string, options: DownloadOptions) {
  const signal = AbortSignal.timeout(options.timeoutMs ?? 15_000);
  let next = rawUrl;

  for (let redirects = 0; redirects <= (options.maxRedirects ?? 3); redirects += 1) {
    const target = await validateOutboundUrl(next, options.resolveAll);
    if (!target.ok) {
      throw new DownloadError(target.reason === "host_unresolvable" ? "unreachable" : "not_allowed");
    }

    let hop: Hop;
    try {
      hop = await downloadHop(target.url, options, signal);
    } catch (error) {
      if (error instanceof DownloadError) {
        throw error;
      }
      if (error instanceof OutboundAddressBlockedError) {
        throw new DownloadError("not_allowed", { cause: error });
      }
      throw new DownloadError(signal.aborted ? "timeout" : "unreachable", { cause: error });
    }

    if ("body" in hop) {
      return { ...hop, url: target.url };
    }
    next = hop.redirectTo.toString();
  }

  throw new DownloadError("too_many_redirects");
}
