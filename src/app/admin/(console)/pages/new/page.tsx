import type { Metadata } from "next";

import { PostEditor } from "@/components/editor/Editor";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({ title: "Create page", description: "Write a new static page." });

export default async function NewStaticPage() {
  const { user } = await requirePageAccess("page:create");
  return <PostEditor kind="page" user={{ id: user.id, role: user.role }} aiEnabled={false} />;
}
