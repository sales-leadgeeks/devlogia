import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import type MockRedisClass from "../../../tests/mocks/ioredis";

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const ada = { userId: "u1", name: "Ada", state: "editing" } as const;
const bob = { userId: "u2", name: "Bob", state: "viewing" } as const;

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function load(withRedis: boolean) {
  vi.stubEnv("REDIS_URL", withRedis ? "redis://localhost:6379" : "");
  vi.stubEnv("RATE_LIMIT_REDIS_URL", "");
  const MockRedis = (await import("ioredis")).default as unknown as typeof MockRedisClass;
  MockRedis.reset();
  (await import("@/lib/redis")).resetRedisForTests();
  return { MockRedis, ...(await import("@/lib/presence")) };
}

describe.each([
  ["with Redis", true],
  ["in one process", false],
])("presence %s", (_name, withRedis) => {
  test("shows others at the same place, and never oneself", async () => {
    const { arrive } = await load(withRedis);
    expect(await arrive("post:1", ada)).toEqual([]);
    expect(await arrive("post:1", bob)).toEqual([ada]);
    expect(await arrive("post:1", { ...ada, state: "viewing" })).toEqual([bob]);
    expect(await arrive("post:2", bob)).toEqual([]);
  });

  test("forgets people who stopped reporting, or said that they left", async () => {
    const { arrive, leave } = await load(withRedis);
    await arrive("post:1", ada);
    await arrive("post:1", bob);
    vi.setSystemTime(Date.now() + 30_000);
    expect(await arrive("post:1", bob)).toEqual([ada]);
    vi.setSystemTime(Date.now() + 20_000);
    expect(await arrive("post:1", bob)).toEqual([]);
    await arrive("post:1", ada);
    await leave("post:1", ada.userId);
    expect(await arrive("post:1", bob)).toEqual([]);
  });

  test("knows where people are", async () => {
    const { arrive, whereAre } = await load(withRedis);
    await arrive("post:1", ada);
    const found = await whereAre(["u1", "u2"]);
    expect([...found]).toEqual([["u1", { place: "post:1", state: "editing" }]]);
    vi.setSystemTime(Date.now() + 46_000);
    expect((await whereAre(["u1"])).size).toBe(0);
  });
});

test("a Redis that fails hides others, but stops nobody", async () => {
  const { arrive, leave, whereAre, MockRedis } = await load(true);
  await arrive("post:1", ada);
  MockRedis.controls.commandError = new Error("down");
  expect(await arrive("post:1", bob)).toEqual([]);
  await leave("post:1", bob.userId);
  expect((await whereAre(["u1"])).size).toBe(0);
});
