import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DraftPreview } from "@/components/blog/draft-preview";
import { verifyDraftPreviewToken } from "@/lib/cms/preview-token";
import { prisma } from "@/lib/prisma";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

type PageProps = {
  readonly params: Promise<{ id: string }>;
  readonly searchParams: Promise<{ token?: string | string[] }>;
};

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
