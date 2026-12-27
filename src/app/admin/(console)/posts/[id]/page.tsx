import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { PostEditor } from "@/components/editor/Editor";
import { toEditorPost } from "@/components/editor/lib/document";
import { isAIEnabled } from "@/lib/ai/task";
import { isNewsConfigured } from "@/lib/news";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { latestFeedback } from "@/lib/cms/feedback";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { can } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";

type PageProps = {
  params: Promise<{ id: string }>;
};

/** The post and the reader, or null when it does not exist for them. */
const loadPost = cache(async (id: string) => {
  const { user } = await requirePageAccess("post:view");
  const post = await prisma.post.findUnique({ where: { id }, include: { tags: { include: { tag: true } }, series: { select: { title: true } } } });
  return post && can(user, "post:view", post) ? { post, user } : null;
});

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const loaded = isDatabaseEnabled ? await loadPost(id) : null;
  return buildMetadata({ title: loaded ? `Edit · ${loaded.post.title}` : "Post not found" });
}

export default async function EditPostPage({ params }: PageProps) {
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Editor unavailable" />;
  }

  const { id } = await params;
  const loaded = await loadPost(id);
  if (!loaded) {
    notFound();
  }

  const { post, user } = loaded;
  return (
    <PostEditor
      initialPost={toEditorPost(post)}
      user={{ id: user.id, role: user.role }}
      aiEnabled={await isAIEnabled()}
      newsEnabled={isNewsConfigured()}
      feedback={post.status === "CHANGES_REQUESTED" ? await latestFeedback("post", id) : null}
    />
  );
}
