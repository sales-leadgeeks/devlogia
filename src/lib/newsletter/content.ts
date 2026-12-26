import type { EmailMessage } from "@/lib/email/message";
import { siteConfig } from "@/lib/seo";

export type NewsletterPost = { readonly title: string; readonly slug: string; readonly summary: string | null };

const postUrl = (slug: string) => `${siteConfig.url}/blog/${slug}`;

const footer = (unsubscribeUrl: string) =>
  `You get this because you subscribed to ${siteConfig.name}. Change how often we write, or stop: ${unsubscribeUrl}`;

export const announcementEmail = (post: NewsletterPost, unsubscribeUrl: string): EmailMessage => ({
  subject: post.title,
  heading: post.title,
  paragraphs: post.summary ? [post.summary] : [],
  action: { label: "Read the article", url: postUrl(post.slug) },
  footer: footer(unsubscribeUrl),
});

export function digestEmail(posts: readonly NewsletterPost[], unsubscribeUrl: string): EmailMessage {
  const [first, ...others] = posts;
  return {
    subject: others.length > 0 ? `${first.title}, and ${others.length} more` : first.title,
    heading: posts.length === 1 ? "New this week" : `${posts.length} new articles`,
    paragraphs: [],
    items: posts.map((post) => ({ title: post.title, text: post.summary ?? "", url: postUrl(post.slug) })),
    footer: footer(unsubscribeUrl),
  };
}
