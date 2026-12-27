import { AIError, completeJson, completeText, type AIOutcome } from "@/lib/ai/client";
import { translateFieldsPrompt, translationPrompt } from "@/lib/ai/prompts";
import { z } from "zod";

export type SupportedLanguageCode = "id" | "es" | "fr" | "de" | "ja" | "en" | "zh";

type SupportedLanguage = { readonly code: SupportedLanguageCode; readonly name: string };

export const SUPPORTED_LANGUAGES: readonly SupportedLanguage[] = [
  { code: "id", name: "Indonesian" },
  { code: "es", name: "Spanish" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
  { code: "ja", name: "Japanese" },
  { code: "zh", name: "Chinese" },
  { code: "en", name: "English" },
];

type Preserved = { readonly text: string; readonly originals: readonly string[] };

/** Code blocks, inline code, and the tags of components. The text inside a component is translated. */
const PRESERVED = /```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]+`|<\/?[A-Z][^<>]*>/g;

/** Puts numbered marks in the place of everything a translation must not touch. */
export function preserveMdxElements(mdx: string): Preserved {
  const originals: string[] = [];
  const text = mdx.replace(PRESERVED, (original) => `⟦${originals.push(original)}⟧`);
  return { text, originals };
}

/** Puts the originals back. Null when a mark is missing or appears twice: then code would be lost. */
export function restoreMdxElements(text: string, originals: readonly string[]): string | null {
  const seen = new Set<number>();
  let isIntact = true;
  const restored = text.replace(/⟦\s*(\d+)\s*⟧/g, (_mark, digits: string) => {
    const number = Number(digits);
    isIntact &&= number >= 1 && number <= originals.length && !seen.has(number);
    seen.add(number);
    return originals[number - 1] ?? "";
  });
  return isIntact && seen.size === originals.length ? restored : null;
}

type TextFields = { readonly title?: string; readonly summary?: string; readonly seoTitle?: string; readonly seoDescription?: string };

export type Translation = TextFields & { readonly contentMdx?: string };

const FIELD_LIMITS = { title: 180, summary: 320, seoTitle: 180, seoDescription: 500 } as const;

async function translateFields(fields: TextFields, language: string) {
  const given = Object.entries(fields).filter(([, text]) => text?.trim()) as Array<[keyof typeof FIELD_LIMITS, string]>;
  if (given.length === 0) {
    return null;
  }
  const schema = z.object(Object.fromEntries(given.map(([name]) => [name, z.string().min(1)])));
  return completeJson("translation", schema, translateFieldsPrompt(Object.fromEntries(given), language));
}

const ATTEMPTS = 2;

async function translateContent(contentMdx: string | undefined, language: string) {
  if (!contentMdx?.trim()) {
    return null;
  }
  const { text, originals } = preserveMdxElements(contentMdx);
  if (!/\p{L}/u.test(text.replace(/⟦\d+⟧/g, ""))) {
    // Nothing but code.
    return { contentMdx, provider: "", model: "", usage: { tokensIn: 0, tokensOut: 0 }, isCutOff: false };
  }
  const usage = { tokensIn: 0, tokensOut: 0 };
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    const answer = await completeText(translationPrompt(text, language));
    usage.tokensIn += answer.usage.tokensIn;
    usage.tokensOut += answer.usage.tokensOut;
    const restored = answer.isCutOff ? null : restoreMdxElements(answer.text, originals);
    if (restored !== null) {
      return { ...answer, usage, contentMdx: restored };
    }
  }
  throw new AIError("The translation lost code or components, or was cut off", usage);
}

/** Translates short fields, a part of the text, or both. Code and component tags stay as they are. */
export async function translateMdxDocument({
  targetLanguage,
  contentMdx,
  ...fields
}: Translation & { readonly targetLanguage: SupportedLanguageCode }): Promise<AIOutcome & { readonly translation: Translation }> {
  const language = SUPPORTED_LANGUAGES.find(({ code }) => code === targetLanguage)!.name;
  const [texts, content] = await Promise.all([translateFields(fields, language), translateContent(contentMdx, language)]);
  const answers = [texts, content].filter((answer) => answer !== null);
  return {
    translation: {
      ...Object.fromEntries(
        Object.entries(texts?.data ?? {}).map(([name, text]) => [name, text.trim().slice(0, FIELD_LIMITS[name as keyof typeof FIELD_LIMITS])]),
      ),
      ...(content ? { contentMdx: content.contentMdx } : {}),
    },
    provider: texts?.provider || content?.provider || "",
    model: texts?.model || content?.model || "",
    usage: {
      tokensIn: answers.reduce((sum, { usage }) => sum + usage.tokensIn, 0),
      tokensOut: answers.reduce((sum, { usage }) => sum + usage.tokensOut, 0),
    },
    isCutOff: false,
  };
}
