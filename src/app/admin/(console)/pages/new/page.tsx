import type { Metadata } from "next";

import { PostEditor } from "@/components/editor/Editor";
import { EMPTY_POST } from "@/components/editor/lib/document";
import { isSitePageSlug, sitePage } from "@/content/site-pages";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({ title: "Create page", description: "Write a new static page." });

type PageProps = { readonly searchParams: Promise<{ template?: string | string[] }> };

export default async function NewStaticPage({ searchParams }: PageProps) {
  const { user } = await requirePageAccess("page:create");
  const { template } = await searchParams;
  const initialPost = isSitePageSlug(template) ? { ...EMPTY_POST, slug: template, ...sitePage(template, "en") } : undefined;
  return <PostEditor kind="page" initialPost={initialPost} user={{ id: user.id, role: user.role }} aiEnabled={false} />;
}
