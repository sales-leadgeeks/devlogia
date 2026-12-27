import { expect, expectTypeOf, test } from "vitest";
import type { z } from "zod";

import type { DevlogiaSDK, SearchAnswer } from "../../../../packages/sdk/src";
import { OPERATIONS } from "@/lib/openapi/operations";
import json from "@/lib/openapi/openapi.json";
import type * as answers from "@/lib/openapi/schemas";

type Answer<M extends (...input: never[]) => unknown> = Awaited<ReturnType<M>>;
type Documented<S extends keyof typeof answers> = z.output<(typeof answers)[S]>;

// Checked by `pnpm typecheck`: the SDK promises exactly what the API answers.
test("the types of the SDK are those of the API", () => {
  expectTypeOf<Answer<DevlogiaSDK["posts"]["list"]>>().toEqualTypeOf<Documented<"postListSchema">>();
  expectTypeOf<Answer<DevlogiaSDK["posts"]["get"]>>().toEqualTypeOf<Documented<"postSchema">["post"]>();
  expectTypeOf<Answer<DevlogiaSDK["posts"]["create"]>>().toEqualTypeOf<Documented<"postSchema">["post"]>();
  expectTypeOf<Answer<DevlogiaSDK["posts"]["update"]>>().toEqualTypeOf<Documented<"postSchema">["post"]>();
  expectTypeOf<SearchAnswer>().toEqualTypeOf<Documented<"searchSchema">>();
  expectTypeOf<Answer<DevlogiaSDK["pages"]["list"]>>().toEqualTypeOf<Documented<"pageListSchema">>();
  expectTypeOf<Answer<DevlogiaSDK["analytics"]["report"]>>().branded.toEqualTypeOf<Documented<"analyticsSchema">>();
  expectTypeOf<Answer<DevlogiaSDK["ai"]["improve"]>>().branded.toEqualTypeOf<Documented<"improveAnswer">>();
  expectTypeOf<Answer<DevlogiaSDK["ai"]["outline"]>>().branded.toEqualTypeOf<Documented<"outlineAnswer">>();
  expectTypeOf<Answer<DevlogiaSDK["ai"]["describe"]>>().branded.toEqualTypeOf<Documented<"metadataAnswer">>();
  expectTypeOf<Answer<DevlogiaSDK["federation"]["query"]>>().toEqualTypeOf<Documented<"federationSchema">>();
});

/** Methods of the SDK, by the operation they use. */
const SDK_METHODS = [
  "GET /api/posts", "POST /api/posts", "GET /api/posts/{id}", "PATCH /api/posts/{id}", "GET /api/posts/search", "GET /api/pages", "GET /api/analytics",
  "POST /api/ai/writer", "POST /api/ai/improve", "POST /api/ai/outline", "POST /api/ai/seo", "POST /api/ai/translate",
  "POST /api/webhooks/revalidate", "POST /api/admin/webhooks/deliveries/{id}/replay", "POST /api/federation/query",
];

test("the SDK covers every operation that accepts an API key", () => {
  const paths = json.paths as unknown as Record<string, Record<string, { security: ReadonlyArray<Record<string, unknown>> }>>;
  const withKey = OPERATIONS.filter(({ method, path }) => paths[path][method.toLowerCase()].security.some((entry) => "apiKey" in entry));
  expect(withKey.map(({ method, path }) => `${method} ${path}`).sort()).toEqual([...SDK_METHODS].sort());
});
