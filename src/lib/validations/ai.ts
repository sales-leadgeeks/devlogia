import { z } from "zod";

import { SUPPORTED_LANGUAGES, type SupportedLanguageCode } from "@/lib/ai/mdx-translator";
import { MAX_TRANSLATION_PART } from "@/lib/ai/parts";
import { WRITING_ACTIONS } from "@/lib/ai/prompts";
import { STYLES } from "@/lib/ai/styles";
import { idSchema } from "@/lib/validations/common";

const MAX_CONTENT_LENGTH = 200_000;
export const AI_MAX_BODY_BYTES = 1024 * 1024;

/** Longer selections would not fit into one answer. */
const MAX_SELECTION_LENGTH = 12_000;

const postId = idSchema.nullish();
const content = z.string().max(MAX_CONTENT_LENGTH);
const title = z.string().trim().min(3, "Write a title first").max(300);
const summary = z.string().max(2_000).optional();
const tags = z.array(z.string().min(1).max(100)).max(20).optional();

export const writerSchema = z
  .object({
    postId,
    action: z.enum(WRITING_ACTIONS),
    title: z.string().max(300).default(""),
    summary,
    tags,
    content: content.default(""),
    selection: z.string().max(MAX_SELECTION_LENGTH, "Select less text").default(""),
    /** Wishes about tone and style. */
    instructions: z.string().max(4_000).optional(),
    researchToken: z.string().max(20_000).optional(),
    sourceUrls: z.array(z.url()).min(1).max(6).optional(),
  })
  .superRefine(({ action, title, content, selection }, context) => {
    const need = (isGiven: boolean, field: string, message: string) => {
      if (!isGiven) {
        context.addIssue({ code: "custom", path: [field], message });
      }
    };
    if (action === "draft" || action === "draft_from_sources") {
      need(title.trim().length >= 3, "title", "Write a title first");
    } else if (action === "continue") {
      need(content.trim().length >= 20, "content", "Write a few sentences first");
    } else {
      need(selection.trim().length > 0, "selection", "Select some text first");
    }
  });

export const outlineSchema = z.object({ postId, title, summary, tags, content: content.optional() });

export const metadataSchema = z.object({ postId, title: z.string().max(300).default(""), summary, content: content.min(100, "Write some text first") });

export const improveSchema = z.object({
  postId,
  content: content.min(20, "Write some text first"),
  style: z.enum(Object.keys(STYLES) as [keyof typeof STYLES, ...Array<keyof typeof STYLES>]).default("guide"),
});

const field = (max: number) => z.string().max(max).optional();
export const translateSchema = z
  .object({
    postId,
    targetLanguage: z.enum(SUPPORTED_LANGUAGES.map(({ code }) => code) as [SupportedLanguageCode, ...SupportedLanguageCode[]]),
    title: field(300),
    summary: field(2_000),
    seoTitle: field(300),
    seoDescription: field(2_000),
    contentMdx: z.string().max(MAX_TRANSLATION_PART, `Send at most ${MAX_TRANSLATION_PART} characters at a time`).optional(),
  })
  .refine(
    ({ title, summary, seoTitle, seoDescription, contentMdx }) => [title, summary, seoTitle, seoDescription, contentMdx].some((text) => text?.trim()),
    "Send some text to translate",
  );
