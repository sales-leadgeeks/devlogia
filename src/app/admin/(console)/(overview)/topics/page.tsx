import type { Metadata } from "next";
import Link from "next/link";

import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { EmptyList } from "@/components/admin/list-controls";
import { PageHeader } from "@/components/admin/PageHeader";
import { isEmbeddingEnabled } from "@/lib/ai/embeddings";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { isDatabaseEnabled, prisma } from "@/lib/prisma";
import { buildMetadata } from "@/lib/seo";

const LISTED = 10;

export const metadata: Metadata = buildMetadata({ title: "Topics", description: "Which articles belong together." });

const keywordsOf = (value: unknown) => (Array.isArray(value) ? value.filter((word): word is string => typeof word === "string") : []);

export default async function TopicsPage() {
  await requirePageAccess("topic:view");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Topics unavailable" />;
  }
  const topics = await prisma.topicCluster.findMany({
    include: {
      posts: { orderBy: { score: "desc" }, take: LISTED, select: { postId: true, post: { select: { slug: true, title: true, summary: true } } } },
      _count: { select: { posts: true } },
    },
  });
  topics.sort((a, b) => b._count.posts - a._count.posts);

  return (
    <div className="space-y-8">
      <PageHeader title="Topics">
        Published articles, grouped once a day by what they are about. Shows what you write about a lot, and where something is missing.
      </PageHeader>
      {topics.length === 0 ? (
        <EmptyList>
          {isEmbeddingEnabled()
            ? "Nothing yet. The groups appear after the next run of the job “topics”, see System."
            : "This needs an AI provider that can compare texts: OpenAI or Hugging Face. See AI_PROVIDER in the settings of the server."}
        </EmptyList>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          {topics.map(({ id, label, keywords, posts, _count }) => (
            <section key={id} aria-labelledby={id} className="space-y-3 rounded-xl border border-border p-5">
              <header className="space-y-1">
                <h2 id={id} className="font-semibold">
                  {label}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {_count.posts} {_count.posts === 1 ? "article" : "articles"}. {keywordsOf(keywords).slice(1, 6).join(", ")}
                </p>
              </header>
              <ul className="divide-y divide-border border-t border-border text-sm">
                {posts.map(({ postId, post }) => (
                  <li key={postId} className="py-2">
                    <Link href={`/blog/${post.slug}`} className="font-medium underline-offset-4 hover:underline">
                      {post.title}
                    </Link>
                    {post.summary ? <p className="line-clamp-1 text-muted-foreground">{post.summary}</p> : null}
                  </li>
                ))}
              </ul>
              {_count.posts > LISTED ? <p className="text-sm text-muted-foreground">And {_count.posts - LISTED} more.</p> : null}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
