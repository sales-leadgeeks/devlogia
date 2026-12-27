import { cache } from "react";

export type DeveloperDoc = {
  slug: string[];
  title: string;
  description: string;
  category: string;
  order: number;
  content: string;
};

const docs: DeveloperDoc[] = [
  {
    slug: ["auth"],
    title: "API keys",
    description: "Create a key, choose what it may do, and send it with your requests.",
    category: "Getting started",
    order: 1,
    content: `
# API keys

Published articles and pages can be read without a key. Everything else needs one.

## Create a key

An administrator creates keys in the console under **API keys**. A key acts for the account that created it, so it can never do more than that person. The secret is shown once; the site only keeps a hash of it.

## Send it

\`\`\`bash
curl -H "Authorization: Bearer $DEVLOGIA_API_KEY" "https://blog.example.com/api/analytics?days=7"
\`\`\`

\`\`\`ts
const response = await fetch("https://blog.example.com/api/analytics?days=7", {
  headers: { Authorization: "Bearer " + apiKey },
});
const report = await response.json();
\`\`\`

## What a key may do

| Scope | What for |
| --- | --- |
| posts:read | Drafts and other articles that the account may see |
| posts:write | Create and change articles |
| analytics:read | Visits, reading and referrers |
| ai:use | The AI tools, within the limit of the account |
| webhooks:trigger | Refresh cached pages, send a webhook again |
| federation:sync | Ask the federation index |

## When something goes wrong

Errors are JSON with a text for people in \`error\` and a stable name in \`code\`. When the input was refused, \`issues\` says what is wrong with each field. After a 429, wait as long as the header \`Retry-After\` says.
`,
  },
  {
    slug: ["sdk"],
    title: "TypeScript SDK",
    description: "A typed client for the routes that accept API keys.",
    category: "Getting started",
    order: 2,
    content: `
# TypeScript SDK

The package \`@devlogia/sdk\` is in the repository of this software and is a beta. Build it with \`pnpm sdk:build\`.

## Read and write articles

\`\`\`ts
import { DevlogiaSDK } from "@devlogia/sdk";

const sdk = new DevlogiaSDK({
  baseUrl: "https://blog.example.com",
  token: apiKey,
});

for await (const post of sdk.posts.all()) {
  console.log(post.title, post.url);
}

const draft = await sdk.posts.create({ title: "Hello", contentMdx: "First words" });
\`\`\`

## Everything it can do

- \`posts\`: list, all, get, search, create, update
- \`pages\`: list
- \`analytics\`: report
- \`ai\`: write, improve, outline, describe, translate
- \`webhooks\`: refreshPages, replay
- \`federation\`: query
- \`verifyWebhookSignature\`: checks webhooks that you receive

A request that fails throws a \`DevlogiaError\` with \`status\`, \`code\` and \`issues\`.
`,
  },
  {
    slug: ["plugin", "api"],
    title: "Plugins",
    description: "Describe a plugin and get it into the catalogue.",
    category: "Build integrations",
    order: 1,
    content: `
# Plugins

A plugin runs on your own server. It uses the [API](/developers/docs/auth) to read and change articles, and [webhooks](/developers/docs/webhooks) to hear about changes. It does not run inside this site.

## The manifest

\`\`\`json
{
  "name": "Release notes",
  "version": "1.0.0",
  "entrypoint": "https://plugin.example.com/hook"
}
\`\`\`

The name and the version are required.

## From an idea to the catalogue

1. Send the repository, the manifest and the scopes you need on the page [Submit a plugin](/developers/submissions).
2. An administrator looks at it. They may ask for changes and tell you why.
3. When it is approved, everybody finds it in the catalogue. A new version goes through a review again.
`,
  },
  {
    slug: ["webhooks"],
    title: "Webhooks",
    description: "Hear about published and changed articles, and check that a message is real.",
    category: "Build integrations",
    order: 2,
    content: `
# Webhooks

The site sends a POST request when something is published, changed or taken offline. The people who run it add your address to the setting \`WEBHOOKS_OUTBOUND_URLS\`.

## What you get

The body is JSON. The headers say what happened:

- \`X-Devlogia-Event\`: for example \`post.published\`
- \`X-Devlogia-Event-Id\`: the same for every attempt, so that you can ignore duplicates
- \`X-Devlogia-Timestamp\`: seconds since 1970
- \`X-Devlogia-Signature\`: proves that the message comes from the site

Answer with any status from 200 to 299 within ten seconds. Otherwise the site tries again later, with longer and longer breaks.

The events are \`post.published\`, \`post.updated\` and \`post.unpublished\`, and the same three for \`page\`. All of them have this body:

\`\`\`json
{
  "id": "cmc1x0a9b0001",
  "slug": "hello-world",
  "title": "Hello world",
  "status": "PUBLISHED",
  "publishedAt": "2026-07-01T09:00:00.000Z",
  "changedAt": "2026-07-01T09:00:02.417Z",
  "url": "https://example.com/blog/hello-world"
}
\`\`\`

When the address of something public changes, \`previousUrl\` has the old one. When a translation was published, changed or removed, \`locale\` has its language.

After a failure, messages can arrive in another order than they were sent. Remember \`changedAt\` for each \`id\`, and ignore a message that is older than the last one.

## Check the signature

\`\`\`ts
import { verifyWebhookSignature } from "@devlogia/sdk";

export async function POST(request: Request) {
  const body = await request.text();
  const isReal = await verifyWebhookSignature(
    {
      body,
      timestamp: request.headers.get("x-devlogia-timestamp"),
      signature: request.headers.get("x-devlogia-signature"),
    },
    secret,
  );
  if (!isReal) {
    return new Response("Wrong signature", { status: 401 });
  }
  const event = JSON.parse(body);
  return new Response(null, { status: 204 });
}
\`\`\`

Without the SDK: the signature is \`v1=\` and the HMAC-SHA256 of the timestamp, a dot and the body, in hexadecimal. Refuse messages that are older than five minutes.

## Try it

The [webhook tester](/developers/webhooks/tester) sends such a message to an address of yours. It signs with a key of its own, the setting \`WEBHOOK_SIGNING_KEY\`, so that nobody can pass a test off as a real event. Give your receiver that key while you test.
`,
  },
  {
    slug: ["federation"],
    title: "Federation",
    description: "Share an index of articles with other sites.",
    category: "Build integrations",
    order: 3,
    content: `
# Federation

Sites that share an index can show each other's articles. The index is a server of its own that you or somebody else runs. This site speaks a small protocol with it.

## Sending articles

Every half hour the site sends \`POST /ingest\` with its public articles: title, summary, address, tags and language. Drafts are never sent.

## Asking for articles

The site sends \`POST /query\` with \`query\`, \`tags\`, \`limit\` and its own name in \`tenant\`. The index answers with \`items\`, each with \`postId\`, \`slug\`, \`tenantSlug\`, \`title\`, and if it can \`url\`, \`summary\`, \`tags\` and \`score\`.

## Asking this site

Other programs ask \`POST /api/federation/query\` on this site. They need a key with the scope \`federation:sync\` and have to sign the request with RSA-SHA256. The method \`federation.query\` of the [SDK](/developers/docs/sdk) does both.
`,
  },
  {
    slug: ["billing"],
    title: "Marketplace",
    description: "How plugins are sold and who gets the money.",
    category: "Operate",
    order: 1,
    content: `
# Marketplace

Payments go through Stripe. The site never sees a card.

## From the button to the money

1. A manager gives a plugin a price under **Plugins** in the console. The manager of an organization buys it there, and Stripe shows the payment page.
2. Stripe tells the site about the payment. The order is recorded and the plugin counts as installed.
3. The author gets their share. With a connected Stripe account it is transferred with the payment. Without one, it waits until they connect.

When a payment is returned completely, the plugin is no longer installed. Orders, shares and refunds are under **Sales**.

## Setting it up

Selling needs the modules \`marketplace\` and \`extensions\`. Set \`BILLING_PROVIDER=stripe\`, \`STRIPE_SECRET_KEY\` and \`STRIPE_WEBHOOK_SECRET\`. In Stripe, register the address \`/api/webhooks/stripe\` for the events the operations guide lists. Try everything with test keys first.
`,
  },
];

export const developerDocs = docs;

export const getDeveloperDocs = cache(() =>
  developerDocs.slice().sort((a, b) => a.order - b.order),
);

export function findDeveloperDoc(slug: string[]): DeveloperDoc | undefined {
  const normalised = slug.filter(Boolean).map((part) => part.toLowerCase());
  return developerDocs.find(
    (doc) =>
      doc.slug.length === normalised.length &&
      doc.slug.every((part, index) => part === normalised[index]),
  );
}

export type DeveloperDocNavSection = {
  title: string;
  items: Array<{ title: string; href: string; description: string }>;
};

export const getDeveloperDocNav = cache(() => {
  const grouped = new Map<string, DeveloperDocNavSection>();

  for (const doc of developerDocs) {
    const href = `/developers/docs/${doc.slug.join("/")}`;
    const section = grouped.get(doc.category) ?? {
      title: doc.category,
      items: [],
    };

    section.items.push({
      title: doc.title,
      href,
      description: doc.description,
    });
    grouped.set(doc.category, section);
  }

  return Array.from(grouped.values()).map((section) => ({
    ...section,
    items: section.items.sort((a, b) => a.title.localeCompare(b.title)),
  }));
});

export function extractDocHeadings(content: string) {
  return content
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^#{2,4}\s+/.test(line))
    .map((line) => {
      const match = /^(#{2,4})\s+(.+)$/.exec(line);
      if (!match) {
        return null;
      }
      const [, hashes, title] = match;
      const level = hashes.length;
      const cleaned = title
        .replace(/[<>]/g, "")
        .replace(/\`([^`]+)\`/g, "$1")
        .trim();
      return cleaned
        ? {
            id: cleaned
              .toLowerCase()
              .replace(/[^a-z0-9\s-]/g, "")
              .trim()
              .replace(/\s+/g, "-"),
            title: cleaned,
            level,
          }
        : null;
    })
    .filter((entry): entry is { id: string; title: string; level: number } =>
      Boolean(entry),
    );
}
