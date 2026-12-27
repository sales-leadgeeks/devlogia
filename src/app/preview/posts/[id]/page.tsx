import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DraftPreview } from "@/components/blog/draft-preview";
import { translatorFor } from "@/i18n/translators";
import { verifyDraftPreviewToken } from "@/lib/cms/preview-token";
import { prisma } from "@/lib/prisma";
import { buildMetadata } from "@/lib/seo";

type PageProps = {
  readonly params: Promise<{ id: string }>;
  readonly searchParams: Promise<{ token?: string | string[] }>;
};

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const { token } = await searchParams;
  const isValid = typeof token === "string" && verifyDraftPreviewToken(token, (await params).id);
  return { ...buildMetadata({ title: isValid ? "Preview" : translatorFor("en")("notFound.title") }), robots: { index: false, follow: false } };
}

export default async function PostPreviewPage({ params, searchParams }: PageProps) {
  const { id } = await params;
  const { token } = await searchParams;
  if (typeof token !== "string" || !verifyDraftPreviewToken(token, id)) {
    notFound();
  }

  const draft = await prisma.post.findUnique({ where: { id }, select: { title: true, summary: true, contentMdx: true } });
  if (!draft) {
    notFound();
  }
  return <DraftPreview {...draft} />;
}
