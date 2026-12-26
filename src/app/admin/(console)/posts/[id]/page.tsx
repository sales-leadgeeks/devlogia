import type { Metadata } from "next";
import { notFound } from "next/navigation";

import type { Prisma } from "@prisma/client";

import { PostEditor } from "@/components/editor/Editor";
import { auth } from "@/lib/auth";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { can } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";

type PageProps = {
  params: Promise<{ id: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const prismaModule = await import("@/lib/prisma");
  const { prisma, isDatabaseEnabled } = prismaModule;
  const { id } = await params;

  if (!isDatabaseEnabled) {
    return buildMetadata({ title: "Post unavailable" });
  }

  try {
    const post = await prisma.post.findUnique({
      where: { id },
      select: { title: true, authorId: true },
    });
    const session = await auth();

    if (!post || !can(session?.user, "post:view", post)) {
      return buildMetadata({ title: "Post not found" });
    }

    return buildMetadata({
      title: `Edit · ${post.title}`,
      description: `Edit ${post.title} in the Devlogia editor.`,
    });
  } catch (error) {
    console.error(`Failed to load post metadata for ${id}`, error);
    return buildMetadata({ title: "Post unavailable" });
  }
}

export default async function EditPostPage({ params }: PageProps) {
  const prismaModule = await import("@/lib/prisma");
  const { prisma, isDatabaseEnabled } = prismaModule;
  const { id } = await params;

  if (!isDatabaseEnabled) {
    return (
      <div className="space-y-6 rounded-md border border-dashed border-border bg-muted/40 p-6 text-sm text-muted-foreground">
        <p className="font-medium">Editor unavailable</p>
        <p>
          Configure the <code>DATABASE_URL</code> environment variable to load and edit posts.
        </p>
      </div>
    );
  }

  const { user } = await requirePageAccess("post:view");
  let loadError: unknown | null = null;
  type EditablePost = Prisma.PostGetPayload<{ include: { tags: { include: { tag: true } } } }>;
  let post: EditablePost | null = null;
  let revisions: Array<{ id: string; reason: string; title: string; summary: string | null; contentMdx: string; status: EditablePost["status"]; createdAt: Date }> = [];

  try {
    post = await prisma.post.findUnique({
      where: { id },
      include: { tags: { include: { tag: true } } },
    });
    revisions = await prisma.postRevision.findMany({
      where: { postId: id },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { id: true, reason: true, title: true, summary: true, contentMdx: true, status: true, createdAt: true },
    });
  } catch (error) {
    loadError = error;
    console.error(`Failed to load post ${id} for editing`, error);
  }

  if (!post) {
    if (loadError) {
      return (
        <div className="space-y-6 rounded-md border border-dashed border-border bg-muted/40 p-6 text-sm text-muted-foreground">
          <p className="font-medium">Editor unavailable</p>
          <p>We couldn&apos;t load the post. Verify your database connection and try again.</p>
        </div>
      );
    }

    notFound();
  }

  if (!can(user, "post:view", post)) {
    notFound();
  }

  const initialPost = {
    id: post.id,
    title: post.title,
    slug: post.slug,
    summary: post.summary ?? "",
    contentMdx: post.contentMdx,
    coverUrl: post.coverUrl ?? "",
    status: post.status,
    tags: post.tags.map(({ tag }) => tag.name),
    publishedAt: post.publishedAt ? post.publishedAt.toISOString() : null,
    updatedAt: post.updatedAt.toISOString(),
  } as const;

  const aiEnabled = (process.env.AI_PROVIDER ?? "none").toLowerCase() !== "none";

  return (
    <PostEditor
      mode="edit"
      initialPost={initialPost}
      initialRevisions={revisions.map((revision) => ({ ...revision, createdAt: revision.createdAt.toISOString() }))}
      role={user.role}
      aiEnabled={aiEnabled}
    />
  );
}
