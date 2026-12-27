import { expect, test } from "vitest";

import { DevlogiaSDK } from "../index";

test("federation requests need a private key", async () => {
  const sdk = new DevlogiaSDK({ baseUrl: "https://blog.example.com", token: "key", fetcher: (async () => Response.json({})) as typeof fetch });
  await expect(sdk.federation.query({ query: "x" })).rejects.toThrow("federationPrivateKey");
});
