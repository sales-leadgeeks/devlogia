import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { preserveMdxElements, restoreMdxElements, translateMdxDocument } from "@/lib/ai/mdx-translator";
import { splitMarkdown } from "@/lib/ai/parts";

import { fakeAIProvider } from "../../../../tests/helpers/ai-provider";

const ARTICLE = `# Hello

Here is \`const x = 10\` and code:

\`\`\`ts
function add(a: number, b: number) {
  return a + b;
}
\`\`\`

<Callout type="info">Read this first</Callout>
`;

beforeEach(() => {
  vi.stubEnv("AI_PROVIDER", "openai");
  vi.stubEnv("AI_API_KEY", "key");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("marks for code and components", () => {
  test("hide code and tags, but leave the words in a component to translate", () => {
    const { text, originals } = preserveMdxElements(ARTICLE);
    expect(text).not.toContain("function add");
    expect(text).not.toContain("const x");
    expect(text).not.toContain("<Callout");
    expect(text).toContain("Read this first");
    expect(originals).toHaveLength(4);
    expect(restoreMdxElements(text, originals)).toBe(ARTICLE);
  });

  test("a translation that lost, doubled or invented one is refused", () => {
    const { originals } = preserveMdxElements("Use `a` and `b`.");
    expect(restoreMdxElements("Pakai ⟦2⟧ dan ⟦ 1 ⟧.", originals)).toBe("Pakai `b` dan `a`.");
    for (const broken of ["Pakai ⟦1⟧.", "Pakai ⟦1⟧, ⟦1⟧ dan ⟦2⟧.", "Pakai ⟦1⟧, ⟦2⟧ dan ⟦3⟧."]) {
      expect(restoreMdxElements(broken, originals)).toBeNull();
    }
  });
});

describe("parts", () => {
  test("give the text back and never cut through code", () => {
    const code = `\`\`\`ts\n${"const line = 1;\n\n".repeat(10)}\`\`\`\n\n`;
    const text = `${"A paragraph of some length.\n\n".repeat(12)}${code}${"More text here.\n".repeat(20)}\nEnd`;
    const parts = splitMarkdown(text, 220);
    expect(parts.join("")).toBe(text);
    expect(parts.length).toBeGreaterThan(3);
    for (const part of parts) {
      expect(part.length).toBeLessThanOrEqual(220);
      expect((part.match(/```/g) ?? []).length % 2).toBe(0);
    }
  });

  test("cut a paragraph that is too long at a space", () => {
    const text = "word ".repeat(100).trim();
    const parts = splitMarkdown(text, 33);
    expect(parts.join("")).toBe(text);
    expect(parts.slice(0, -1).every((part) => part.endsWith(" ") && part.length <= 33)).toBe(true);
    expect(splitMarkdown("x".repeat(50), 20).map((part) => part.length)).toEqual([20, 20, 10]);
    expect(splitMarkdown("", 20)).toEqual([]);
  });
});

describe("translateMdxDocument", () => {
  test("translates fields and text, and puts the code back", async () => {
    const calls = fakeAIProvider(({ body }) =>
      body.response_format
        ? { json: { title: "Halo", summary: "Ringkas" } }
        : { text: body.messages[1].content.replace(/<\/?material[^>]*>\n?/g, "").replace("Hello", "Halo").replace("Read this first", "Baca ini dulu") },
    );
    const { translation, usage } = await translateMdxDocument({ targetLanguage: "id", title: "Hello", summary: "Short", contentMdx: ARTICLE });
    expect(translation).toMatchObject({ title: "Halo", summary: "Ringkas" });
    expect(translation.contentMdx).toContain("# Halo");
    expect(translation.contentMdx).toContain("return a + b;");
    expect(translation.contentMdx).toContain('<Callout type="info">Baca ini dulu</Callout>');
    expect(usage).toEqual({ tokensIn: 20, tokensOut: 10 });
    expect(calls[0].body.messages[0].content).toContain("Indonesian");
  });

  test("tries again when code got lost, and fails rather than return a broken text", async () => {
    fakeAIProvider({ text: "Kode hilang" }, { text: "Pakai ⟦1⟧" });
    const { translation } = await translateMdxDocument({ targetLanguage: "id", contentMdx: "Use `x`" });
    expect(translation).toEqual({ contentMdx: "Pakai `x`" });

    fakeAIProvider({ text: "Kode hilang" });
    await expect(translateMdxDocument({ targetLanguage: "id", contentMdx: "Use `x`" })).rejects.toMatchObject({ usage: { tokensIn: 20 } });
  });

  test("a failure is an error, not the original with a language in front", async () => {
    fakeAIProvider({ status: 500 });
    await expect(translateMdxDocument({ targetLanguage: "es", title: "Hello" })).rejects.toThrow("Status 500");
  });

  test("does not ask for a part that is only code", async () => {
    const calls = fakeAIProvider({ text: "never" });
    const code = "```\nls\n```";
    expect((await translateMdxDocument({ targetLanguage: "id", contentMdx: code })).translation).toEqual({ contentMdx: code });
    expect(calls).toHaveLength(0);
  });
});
