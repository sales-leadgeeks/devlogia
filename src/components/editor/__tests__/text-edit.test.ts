import { describe, expect, it } from "vitest";

import { COMMANDS, findCommands } from "@/components/editor/lib/commands";
import {
  applyChange,
  imageMarkdown,
  insertBlock,
  insertLink,
  replaceKnown,
  slashQuery,
  togglePrefix,
  toggleWrap,
  type TextChange,
  type TextState,
} from "@/components/editor/lib/text-edit";
import { countWords } from "@/lib/markdown/words";

/** "a [b] c": the brackets mark the selection, "|" a cursor. */
function parse(marked: string): TextState {
  const cursor = marked.indexOf("|");
  if (cursor >= 0) {
    return { value: marked.slice(0, cursor) + marked.slice(cursor + 1), start: cursor, end: cursor };
  }
  const start = marked.indexOf("[[");
  const end = marked.indexOf("]]") - 2;
  return { value: marked.replace("[[", "").replace("]]", ""), start, end };
}

function show({ value, start, end }: TextState) {
  return start === end
    ? `${value.slice(0, start)}|${value.slice(start)}`
    : `${value.slice(0, start)}[[${value.slice(start, end)}]]${value.slice(end)}`;
}

const run = (marked: string, command: (state: TextState) => TextChange) => {
  const state = parse(marked);
  return show(applyChange(state, command(state)));
};

describe("text commands", () => {
  const bold = (state: TextState) => toggleWrap(state, "**", "bold text");
  const italic = (state: TextState) => toggleWrap(state, "*", "italic text");

  it.each([
    ["a [[word]] b", "a **[[word]]** b"],
    ["a **[[word]]** b", "a [[word]] b"],
    ["|", "**[[bold text]]**"],
  ])("bold: %s → %s", (before, after) => expect(run(before, bold)).toBe(after));

  it("does not take bold for italic", () => {
    expect(run("**[[word]]**", italic)).toBe("***[[word]]***");
    expect(run("*[[word]]*", italic)).toBe("[[word]]");
  });

  it.each([
    ["one\nt|wo", "one\n- two|"],
    ["[[one\ntwo]]", "[[- one\n- two]]"],
    ["[[- one\n- two]]", "[[one\ntwo]]"],
    ["[[one\n- two]]", "[[- one\n- - two]]"],
  ])("list: %j → %j", (before, after) => expect(run(before, (state) => togglePrefix(state, "- "))).toBe(after));

  it("numbers the lines of a list", () => {
    expect(run("[[a\nb\nc]]", (state) => togglePrefix(state, (index) => `${index + 1}. `))).toBe("[[1. a\n2. b\n3. c]]");
  });

  it.each([
    ["see [[docs]]", "see [docs]([[https://]])"],
    ["see [[https://example.com]]", "see [[[link text]]](https://example.com)"],
    ["|", "[link text]([[https://]])"],
  ])("link: %s → %s", (before, after) => expect(run(before, insertLink)).toBe(after));

  it.each([
    ["|", "X\n|"],
    ["text|", "text\n\nX\n|"],
    ["a\n|\nb", "a\n\nX\n|\nb"],
    ["a|b", "a\n\nX\n\n|b"],
  ])("block: %j → %j", (before, after) => expect(run(before, (state) => insertBlock(state, "X"))).toBe(after));

  it("keeps image Markdown valid whatever the name contains", () => {
    expect(imageMarkdown("/uploads/a (1).png", "A [draft]\nplan")).toBe("![A  draft  plan](/uploads/a%20%281%29.png)");
  });

  it("every command keeps the text around it", () => {
    for (const command of COMMANDS) {
      if ("run" in command) {
        const result = run("before\n\n|\n\nafter", command.run);
        expect(result, command.id).toMatch(/^before\n\n[^]*\n\nafter$/);
      }
    }
  });
});

describe("slash commands", () => {
  it.each([
    ["/|", ""],
    ["text\n/he|", "he"],
    ["/code bl|", "code bl"],
  ])("%j opens with %j", (marked, query) => expect(slashQuery(parse(marked))?.query).toBe(query));

  it.each(["a /|", "https://|", "/a/b|", "/[[he]]", "text|"])("%j does not", (marked) =>
    expect(slashQuery(parse(marked))).toBeNull(),
  );

  it("finds commands by name and by other words", () => {
    expect(findCommands("code").map(({ id }) => id)).toEqual(["code", "code-block"]);
    expect(findCommands("photo").map(({ id }) => id)).toEqual(["image"]);
    expect(findCommands("nothing like this")).toEqual([]);
    expect(findCommands("")).toHaveLength(COMMANDS.length);
  });
});

it("counts the words a reader sees", () => {
  expect(countWords("")).toBe(0);
  expect(countWords("It's a well-known **fact**.")).toBe(4);
  expect(countWords("[Two words](https://example.com/not/counted)\n\n```ts\nconst no = 1;\n```")).toBe(2);
  expect(countWords("Héllo wörld 日本語")).toBe(3);
});

describe("replaceKnown", () => {
  const replace = (value: string, known: { text: string; start?: number }) => {
    const state = { value, start: 0, end: 0 };
    const change = replaceKnown(state, known, "NEW");
    return change && applyChange(state, change).value;
  };

  it("prefers the place it was read from, and follows the text when it moved", () => {
    expect(replace("a b a", { text: "a", start: 4 })).toBe("a b NEW");
    expect(replace("in front, old text", { text: "old text", start: 0 })).toBe("in front, NEW");
  });

  it("changes nothing when the text is gone or not unique", () => {
    expect(replace("something else", { text: "old", start: 0 })).toBeNull();
    expect(replace("x a b a", { text: "a", start: 0 })).toBeNull();
    expect(replace("abc", { text: "" })).toBeNull();
  });
});
