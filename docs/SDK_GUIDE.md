# SDK guide (beta)

`packages/sdk` holds the TypeScript client `@devlogia/sdk`. It only has methods for routes that accept API keys, and `tests/integration/sdk.test.ts` runs every one of them against the real route handlers.

```bash
pnpm sdk:build
```

writes CommonJS, ES modules and types to `packages/sdk/dist`.

```ts
import { DevlogiaSDK, DevlogiaError } from "@devlogia/sdk";

const sdk = new DevlogiaSDK({ baseUrl: "https://blog.example.com", token: process.env.DEVLOGIA_API_KEY });

for await (const post of sdk.posts.all()) {
  console.log(post.title, post.url);
}

try {
  await sdk.posts.create({ title: "Hello", contentMdx: "First words", action: "submit" });
} catch (error) {
  if (error instanceof DevlogiaError) {
    console.error(error.status, error.code, error.issues);
  }
}
```

| Module       | Methods                                                | Scope                                               |
| ------------ | ------------------------------------------------------ | --------------------------------------------------- |
| `posts`      | `list`, `all`, `get`, `search`, `create`, `update`      | none for public articles, `posts:read`, `posts:write` |
| `pages`      | `list`                                                  | none                                                |
| `analytics`  | `report`                                                | `analytics:read`                                    |
| `ai`         | `write`, `improve`, `outline`, `describe`, `translate` | `ai:use`                                            |
| `webhooks`   | `refreshPages`, `replay`                                | `webhooks:trigger`                                  |
| `federation` | `query`                                                 | `federation:sync`, and `federationPrivateKey`       |

`verifyWebhookSignature({ body, timestamp, signature }, secret)` checks webhooks that you receive. Pass the body as it arrived, before it is parsed. After a failure messages can arrive in another order, so compare `changedAt` with the last one you have for the same `id`.

## Changes in 2.0.0

- `baseUrl` is required. The old default was an address that does not exist.
- `feed`, `insights` and `auth` are gone. They called routes that never existed.
- `ai.listExtensions`, `createExtension`, `logUsage`, `listWorkspaces` and `createWorkspace` are gone. Those routes only accept sessions of people.
- `verifyWebhookSignature` takes the timestamp as well. The old version checked a format the site never sent, so it always answered no.
- Errors are a `DevlogiaError` instead of a text.

## Publishing

Nobody but the owner publishes the package. Set the version in `packages/sdk/package.json`, then run `pnpm sdk:publish`.
