import { PostCard } from "@/components/blog/post-list";
import type { Translator } from "@/i18n/translate";
import type { PostCard as Post } from "@/lib/blog/queries";

export function RelatedPosts({ t, posts }: { readonly t: Translator; readonly posts: readonly Post[] }) {
  if (posts.length === 0) {
    return null;
  }
  return (
    <section aria-labelledby="related" className="border-t border-border/70 pt-10">
      <h2 id="related" className="text-2xl font-semibold tracking-[-0.03em]">
        {t("post.related")}
      </h2>
      <div className="mt-6 grid gap-x-6 gap-y-10 md:grid-cols-3">
        {posts.map((post) => (
          <PostCard key={post.id} t={t} post={post} />
        ))}
      </div>
    </section>
  );
}
