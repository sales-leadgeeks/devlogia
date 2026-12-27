import type { Metadata } from "next";

import { PostEditor } from "@/components/editor/Editor";
import { isAIEnabled } from "@/lib/ai/task";
import { isNewsConfigured } from "@/lib/news";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({
  title: "Create post",
  description: "Draft a new blog post with autosave and MDX preview.",
});

export default async function NewPostPage() {
  const { user } = await requirePageAccess("post:create");
  return <PostEditor user={{ id: user.id, role: user.role }} aiEnabled={await isAIEnabled()} newsEnabled={isNewsConfigured()} />;
}
