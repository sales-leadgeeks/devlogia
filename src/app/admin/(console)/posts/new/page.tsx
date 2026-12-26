import type { Metadata } from "next";

import { PostEditor } from "@/components/editor/Editor";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({
  title: "Create post",
  description: "Draft a new blog post with autosave and MDX preview.",
});

export default async function NewPostPage() {
  const { user } = await requirePageAccess("post:create");
  const aiEnabled = (process.env.AI_PROVIDER ?? "none").toLowerCase() !== "none";
  return <PostEditor mode="create" role={user.role} aiEnabled={aiEnabled} />;
}
