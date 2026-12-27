import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { PostEditor } from "@/components/editor/Editor";
import { toEditorPost } from "@/components/editor/lib/document";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { latestFeedback } from "@/lib/cms/feedback";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { buildMetadata } from "@/lib/seo";

type PageProps = {
  params: Promise<{ id: string }>;
};

const loadPage = cache(async (id: string) => {
  const { user } = await requirePageAccess("page:view");
  const page = await prisma.page.findUnique({ where: { id } });
  return page && { page, user };
});

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const loaded = isDatabaseEnabled ? await loadPage(id) : null;
  return buildMetadata({ title: loaded ? `Edit · ${loaded.page.title}` : "Page not found" });
}

export default async function EditStaticPage({ params }: PageProps) {
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Editor unavailable" />;
  }

  const { id } = await params;
  const loaded = await loadPage(id);
  if (!loaded) {
    notFound();
  }

  const { page, user } = loaded;
  return (
    <PostEditor
      kind="page"
      initialPost={toEditorPost(page)}
      user={{ id: user.id, role: user.role }}
      aiEnabled={false}
      feedback={page.status === "CHANGES_REQUESTED" ? await latestFeedback("page", id) : null}
    />
  );
}
