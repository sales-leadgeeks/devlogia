import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { TranslationEditor } from "@/components/editor/TranslationEditor";
import { isLocale, LOCALE_NAMES } from "@/i18n/config";
import { HttpError } from "@/lib/api/errors";
import { isAIEnabled } from "@/lib/ai/task";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { loadTranslation } from "@/lib/cms/translations";
import { isDatabaseEnabled } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";

type PageProps = { readonly params: Promise<{ id: string; locale: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  return buildMetadata({ title: isLocale(locale) ? `Translation into ${LOCALE_NAMES[locale]}` : "Not found" });
}

export default async function TranslationPage({ params }: PageProps) {
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Editor unavailable" />;
  }
  const { user } = await requirePageAccess("post:view");
  const { id, locale } = await params;
  if (!isLocale(locale)) {
    notFound();
  }
  const loaded = await loadTranslation(user, id, locale).catch((error: unknown) => {
    if (error instanceof HttpError && error.status === 404) {
      notFound();
    }
    throw error;
  });

  const { original, translation } = loaded;
  const text = <Row extends { summary: string | null; seoTitle: string | null; seoDescription: string | null }>(row: Row) => ({
    ...row,
    summary: row.summary ?? "",
    seoTitle: row.seoTitle ?? "",
    seoDescription: row.seoDescription ?? "",
  });
  return (
    <TranslationEditor
      original={text(original)}
      locale={locale}
      initial={translation && { ...text(translation), updatedAt: translation.updatedAt.toISOString() }}
      user={{ id: user.id, role: user.role }}
      aiEnabled={can(user, "ai:use") && (await isAIEnabled())}
    />
  );
}
