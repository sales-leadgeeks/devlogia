export type DevlogiaSDKOptions = {
  /** The address of the site, for example "https://blog.example.com". */
  baseUrl: string;
  /** An API key from the console. Public articles can be read without one. */
  token?: string;
  /** Another implementation of `fetch`, for old runtimes and tests. */
  fetcher?: typeof fetch;
  /** The private key (PKCS #8, PEM) that signs federation requests. */
  federationPrivateKey?: string;
};

/** What the API answered when something went wrong. `code` stays the same between versions. */
export class DevlogiaError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    /** What is wrong with single fields, when the input was refused. */
    readonly issues: ReadonlyArray<{ readonly path: string; readonly message: string }> = [],
  ) {
    super(message);
    this.name = "DevlogiaError";
  }
}

export type Query = Readonly<Record<string, string | number | boolean | null | undefined>>;
type RequestOptions = { readonly query?: Query; readonly body?: unknown; readonly headers?: Readonly<Record<string, string>>; readonly signal?: AbortSignal };

async function toError(response: Response) {
  const body = (await response.json().catch(() => null)) as { error?: string; code?: string; issues?: DevlogiaError["issues"] } | null;
  return new DevlogiaError(body?.error ?? `The request failed with status ${response.status}`, response.status, body?.code ?? "unknown", body?.issues);
}

export class HttpClient {
  private readonly base: URL;
  private readonly fetcher: typeof fetch;

  constructor(private readonly options: DevlogiaSDKOptions) {
    this.base = new URL(options.baseUrl);
    this.fetcher = options.fetcher ?? globalThis.fetch.bind(globalThis);
  }

  async send(method: string, path: string, { query = {}, body, headers, signal }: RequestOptions = {}): Promise<Response> {
    const url = new URL(path, this.base);
    for (const [name, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) {
        url.searchParams.set(name, String(value));
      }
    }
    const response = await this.fetcher(url, {
      method,
      signal,
      headers: {
        Accept: "application/json",
        ...(this.options.token ? { Authorization: `Bearer ${this.options.token}` } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...headers,
      },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    if (!response.ok) {
      throw await toError(response);
    }
    return response;
  }

  async request<T>(method: string, path: string, options?: RequestOptions): Promise<T> {
    return (await (await this.send(method, path, options)).json()) as T;
  }
}
