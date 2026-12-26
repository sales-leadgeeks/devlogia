import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { inspectComment } from "@/lib/comments/spam";
import { readSignedValue, signValue } from "@/lib/security/signed-link";

const inspect = (changes: Partial<Parameters<typeof inspectComment>[0]>) =>
  inspectComment({ authorName: "Ada", authorEmail: "ada@example.com", content: "Thanks, this helped me.", duplicates: 0, elapsedMs: 20_000, ...changes });

describe("spam check", () => {
  it.each([
    [{}],
    [{ content: "I use `fetch()` with a timeout, see the MDN page. What do you think about AbortSignal?" }],
    [{ content: "OK" }],
    [{ content: "日本語のコメントです。とても役に立ちました。ありがとうございます。" }],
    [{ elapsedMs: undefined }],
  ])("lets normal comments pass: %j", (changes) => expect(inspect(changes)).toEqual({ verdict: "clean", reasons: [] }));

  it.each([
    [{ content: "I wrote about this: https://example.com/post" }, "a link"],
    [{ elapsedMs: 300 }, "sent within two seconds"],
    [{ duplicates: 1 }, "same text posted before"],
    [{ content: "THIS IS THE BEST ARTICLE EVER WRITTEN" }, "only capital letters"],
    [{ authorName: "cheap-shoes.com" }, "an address as the name"],
  ])("sends doubtful ones to a person: %j", (changes, reason) => {
    expect(inspect(changes)).toEqual({ verdict: "suspicious", reasons: [reason] });
  });

  it.each([
    [{ website: "https://spam.example" }],
    [{ content: "https://a.example https://b.example www.c.example <a href=x>" }],
    [{ content: "Best casino and viagra, click here" }],
    [{ duplicates: 4 }],
    [{ content: "Nice! https://a.example", elapsedMs: 100 }],
  ])("recognizes spam: %j", (changes) => expect(inspect(changes).verdict).toBe("spam"));
});

describe("signed links", () => {
  beforeEach(() => vi.stubEnv("AUTH_SECRET", "one-secret"));
  afterEach(() => vi.unstubAllEnvs());

  it("reads only what this site signed for this purpose", () => {
    const token = signValue("comment-replies", "ada@example.com");
    expect(readSignedValue("comment-replies", token)).toBe("ada@example.com");
    expect(readSignedValue("newsletter", token)).toBeNull();
    const [, signature] = token.split(".");
    expect(readSignedValue("comment-replies", `${Buffer.from("eve@example.com").toString("base64url")}.${signature}`)).toBeNull();
    for (const broken of ["", ".", "abc", "abc."]) {
      expect(readSignedValue("comment-replies", broken)).toBeNull();
    }
    vi.stubEnv("AUTH_SECRET", "another-secret");
    expect(readSignedValue("comment-replies", token)).toBeNull();
  });
});
