import { PostCard } from "@/components/blog/post-list";
import type { PostCard as Post } from "@/lib/blog/queries";

export function RelatedPosts({ posts }: { readonly posts: readonly Post[] }) {
  if (posts.length === 0) {
    return null;
  }
  return (
    <section aria-label="Related posts" className="border-t border-border/70 pt-10">
      <h2 className="text-2xl font-semibold tracking-[-0.03em]">Related articles</h2>
      <div className="mt-6 grid gap-x-6 gap-y-10 md:grid-cols-3">
        {posts.map((post) => (
          <PostCard key={post.id} post={post} />
        ))}
      </div>
    </section>
  );
}
