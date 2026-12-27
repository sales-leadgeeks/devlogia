import { createHash } from "node:crypto";

import type { PostTranslation, Prisma, TranslationStatus } from "@prisma/client";

import { LOCALE_NAMES, LOCALES, toLocale, type Locale } from "@/i18n/config";
import { conflict, forbidden, notFound } from "@/lib/api/errors";
import { queueContentEvent, type ContentEffects } from "@/lib/cms/engine";
import type { LifecycleActor } from "@/lib/cms/lifecycle";
import { planTranslationAction, planTranslationEdit, type TranslationAction } from "@/lib/cms/translation-workflow";
import { countWords } from "@/lib/markdown/words";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { siteConfig } from "@/lib/seo";

type Original = { readonly title: string; readonly summary: string | null; readonly contentMdx: string };

/** Changes when the original text does, but not when somebody edits its tags or its date. */
export const originalHash = ({ title, summary, contentMdx }: Original) =>
  createHash("sha256").update(JSON.stringify([title, summary ?? "", contentMdx])).digest("base64url");

const originalSelect = {
  id: true,
  slug: true,
  status: true,
  publishedAt: true,
  authorId: true,
  locale: true,
  title: true,
  summary: true,
  contentMdx: true,
  seoTitle: true,
  seoDescription: true,
} satisfies Prisma.PostSelect;

async function loadOriginal(actor: LifecycleActor, postId: string) {
  const post = await prisma.post.findUnique({ where: { id: postId }, select: originalSelect });
  if (!post || !can(actor, "post:view", post)) {
    throw notFound("Post not found");
  }
  return post;
}

export type TranslationSummary = {
  readonly locale: Locale;
  readonly status: TranslationStatus | null;
  /** The original has changed since this was translated. */
  readonly isOutdated: boolean;
};

/** One entry for every language the post is not written in. */
export async function listTranslations(actor: LifecycleActor, postId: string): Promise<TranslationSummary[]> {
  const post = await loadOriginal(actor, postId);
  const rows = await prisma.postTranslation.findMany({ where: { postId }, select: { locale: true, status: true, sourceHash: true } });
  const hash = originalHash(post);
  return LOCALES.filter((locale) => locale !== post.locale).map((locale) => {
    const row = rows.find((entry) => entry.locale === locale);
    return { locale, status: row?.status ?? null, isOutdated: Boolean(row) && row?.sourceHash !== hash };
  });
}

/** A translation next to the text it is made from. */
export async function loadTranslation(actor: LifecycleActor, postId: string, locale: Locale) {
  const post = await loadOriginal(actor, postId);
  if (post.locale === locale) {
    throw notFound(`The post itself is in ${LOCALE_NAMES[locale]}`);
  }
  const translation = await prisma.postTranslation.findUnique({ where: { postId_locale: { postId, locale } } });
  return { original: { ...post, locale: toLocale(post.locale), hash: originalHash(post) }, translation };
}

export type TranslationInput = {
  readonly title: string;
  readonly summary: string | null;
  readonly contentMdx: string;
  readonly seoTitle: string | null;
  readonly seoDescription: string | null;
};

type SaveInput = {
  readonly actor: LifecycleActor;
  readonly postId: string;
  readonly locale: Locale;
  readonly content: TranslationInput;
  /** Of the original that was shown next to the text. */
  readonly sourceHash: string;
  /** Of the version that was edited, or null for a new translation. */
  readonly expectedUpdatedAt: Date | null;
  readonly action?: TranslationAction;
  readonly override?: boolean;
};

const CONTENT = ["title", "summary", "contentMdx", "seoTitle", "seoDescription"] as const;
const STALE = "Somebody else changed this translation in the meantime. Load the page again to see it.";

const isLive = (row: { readonly status: TranslationStatus } | null) => row?.status === "PUBLISHED";

type OriginalRow = Prisma.PostGetPayload<{ select: typeof originalSelect }>;

/** The page of a post changes with every public translation of it, unless the post itself is not public. */
const isPublic = ({ status }: Pick<OriginalRow, "status">) => status === "PUBLISHED";

async function tellOthers(tx: Prisma.TransactionClient, original: OriginalRow, locale: Locale) {
  if (isPublic(original)) {
    await queueContentEvent(tx, "post.updated", original, `${siteConfig.url}/blog/${original.slug}`, { locale });
  }
}

const effectsOf = (original: OriginalRow, isVisible: boolean): ContentEffects => ({
  paths: isVisible ? [`/blog/${original.slug}`] : [],
  hasEvents: isVisible && isPublic(original),
});

/** Saves the text and, with an action, moves it on in the same step. */
export async function saveTranslation(input: SaveInput): Promise<{ row: PostTranslation; effects: ContentEffects }> {
  const { actor, postId, locale, content, sourceHash, expectedUpdatedAt, action } = input;
  const { original, translation } = await loadTranslation(actor, postId, locale);
  if (!can(actor, "post:update", original)) {
    throw forbidden("You are not allowed to translate this post");
  }
  if ((translation?.updatedAt.getTime() ?? null) !== (expectedUpdatedAt?.getTime() ?? null)) {
    throw conflict(STALE);
  }

  const hasChanges = !translation || CONTENT.some((column) => translation[column] !== content[column]) || translation.sourceHash !== sourceHash;
  const status = translation?.status ?? "DRAFT";
  if (hasChanges) {
    planTranslationEdit({ actor, post: original, status });
  }
  // Somebody who changes the text cannot be the one who approves it.
  const editorId = hasChanges ? actor.id : (translation?.editorId ?? null);
  const plan = action ? planTranslationAction({ actor, post: original, status, editorId, action, override: input.override }) : null;
  const next = plan?.to ?? status;
  const goesLive = next === "PUBLISHED" && !isLive(translation);

  const row = await prisma.$transaction(async (tx) => {
    const data = {
      ...content,
      wordCount: countWords(content.contentMdx),
      sourceHash,
      editorId,
      status: next,
      ...(goesLive ? { publishedAt: new Date() } : {}),
    };
    if (translation) {
      // Always later than before, even within the same millisecond: it is the version number.
      const updatedAt = new Date(Math.max(Date.now(), translation.updatedAt.getTime() + 1));
      const { count } = await tx.postTranslation.updateMany({ where: { id: translation.id, updatedAt: translation.updatedAt }, data: { ...data, updatedAt } });
      if (count === 0) {
        throw conflict(STALE);
      }
    } else {
      // Of two people who start at the same time, one hits the unique index.
      const { count } = await tx.postTranslation.createMany({ data: { ...data, postId, locale }, skipDuplicates: true });
      if (count === 0) {
        throw conflict(STALE);
      }
    }
    const steps = [...(hasChanges ? [translation ? "translation_update" : "translation_create"] : []), ...(action ? [`translation_${action}`] : [])];
    await tx.auditLog.createMany({
      data: steps.map((step) => ({
        userId: actor.id,
        action: `post:${step}`,
        targetId: postId,
        meta: { slug: original.slug, locale, ...(plan?.isOverride && step.endsWith(action ?? "") ? { override: true } : {}) },
      })),
    });
    const saved = await tx.postTranslation.findUniqueOrThrow({ where: { postId_locale: { postId, locale } } });
    if (isLive(translation) || isLive(saved)) {
      await tellOthers(tx, original, locale);
    }
    return saved;
  });

  return { row, effects: effectsOf(original, isLive(translation) || isLive(row)) };
}

export async function deleteTranslation(actor: LifecycleActor, postId: string, locale: Locale): Promise<ContentEffects> {
  const { original, translation } = await loadTranslation(actor, postId, locale);
  if (!translation) {
    throw notFound("There is no such translation");
  }
  if (!can(actor, "post:delete", original) || (isLive(translation) && !can(actor, "post:publish"))) {
    throw forbidden("You are not allowed to delete this translation");
  }
  await prisma.$transaction(async (tx) => {
    await tx.postTranslation.delete({ where: { id: translation.id } });
    await tx.auditLog.create({
      data: { userId: actor.id, action: "post:translation_delete", targetId: postId, meta: { slug: original.slug, locale, title: translation.title } },
    });
    if (isLive(translation)) {
      await tellOthers(tx, original, locale);
    }
  });
  return effectsOf(original, isLive(translation));
}

/** Translations that wait for somebody to read them. */
export function listTranslationsInReview(actor: LifecycleActor, isOwnOnly: boolean) {
  return prisma.postTranslation.findMany({
    where: { status: "IN_REVIEW", ...(isOwnOnly ? { post: { authorId: actor.id } } : {}) },
    orderBy: { updatedAt: "asc" },
    take: 100,
    select: { postId: true, locale: true, title: true, updatedAt: true, post: { select: { title: true } } },
  });
}
