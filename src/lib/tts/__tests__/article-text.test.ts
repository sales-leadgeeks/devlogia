import { expect, test } from "vitest";

import { readSpeechParts, splitForSpeech } from "@/lib/tts/article-text";

function article(html: string) {
  const element = document.createElement("div");
  element.innerHTML = html;
  return element;
}

test("reads headings, paragraphs and nested lists in order, each once, and skips code", () => {
  const parts = readSpeechParts(
    "Title",
    article(
      "<h2>First</h2><p>One <em>two</em>.</p><pre><code>run()</code></pre><ul><li>Outer<ul><li>Inner</li></ul></li><li><p>Item</p></li></ul><p aria-hidden='true'>x</p>",
    ),
  );
  expect(parts.map((part) => part.text)).toEqual(["Title", "First", "One two.", "Outer", "Inner", "Item"]);
  expect(parts[0].start).toBe(0);
  expect(parts.every((part, index) => index === 0 || part.start > parts[index - 1].start)).toBe(true);
});

test("has at least the title when the article is missing", () => {
  expect(readSpeechParts("Title", null)).toEqual([{ text: "Title", start: 0 }]);
});

test("cuts between sentences, and long sentences between words", () => {
  expect(splitForSpeech("One. Two? Three")).toEqual(["One.", "Two?", "Three"]);
  const parts = splitForSpeech("word ".repeat(100));
  expect(parts.length).toBeGreaterThan(1);
  expect(parts.every((part) => part.length <= 200)).toBe(true);
  expect(parts.join(" ")).toBe("word ".repeat(100).trim());
});
