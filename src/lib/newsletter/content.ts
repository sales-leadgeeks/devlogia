import { localePath, type Locale } from "@/i18n/config";
import type { EmailMessage } from "@/lib/email/message";
import { siteConfig } from "@/lib/seo";

type Text = { readonly locale: string; readonly title: string; readonly summary: string | null };
export type NewsletterPost = Text & { readonly slug: string; readonly translations: readonly Text[] };

/** What the emails need to know about a post. */
export const newsletterPostSelect = {
  locale: true,
  title: true,
  summary: true,
  slug: true,
  translations: { where: { status: "PUBLISHED" }, select: { locale: true, title: true, summary: true } },
} as const;

const site = siteConfig.name;

const TEXTS = {
  en: {
    confirmSubject: `Confirm your subscription to ${site}`,
    confirmHeading: "Please confirm your subscription",
    confirmText: `Somebody, hopefully you, asked to get new articles from ${site} at this address.`,
    confirmAction: "Confirm subscription",
    confirmFooter: "If it was not you, do nothing. Without the confirmation you will not hear from us again.",
    read: "Read the article",
    andMore: (title: string, count: number) => `${title}, and ${count} more`,
    newThisWeek: "New this week",
    newArticles: (count: number) => `${count} new articles`,
    allArticles: "See all articles",
    footer: (url: string) => `You get this because you subscribed to ${site}. Change how often we write, or stop: ${url}`,
  },
  id: {
    confirmSubject: `Konfirmasi langganan Anda ke ${site}`,
    confirmHeading: "Mohon konfirmasi langganan Anda",
    confirmText: `Seseorang, semoga Anda sendiri, meminta artikel baru dari ${site} dikirim ke alamat ini.`,
    confirmAction: "Konfirmasi langganan",
    confirmFooter: "Jika itu bukan Anda, abaikan saja. Tanpa konfirmasi, kami tidak akan menulis lagi.",
    read: "Baca artikel",
    andMore: (title: string, count: number) => `${title}, dan ${count} lainnya`,
    newThisWeek: "Baru minggu ini",
    newArticles: (count: number) => `${count} artikel baru`,
    allArticles: "Lihat semua artikel",
    footer: (url: string) => `Anda menerima email ini karena berlangganan ${site}. Ubah seberapa sering kami menulis, atau berhenti: ${url}`,
  },
};

const postUrl = (locale: Locale, slug: string) => `${siteConfig.url}${localePath(locale, `/blog/${slug}`)}`;

const textFor = (post: NewsletterPost, locale: Locale): Text =>
  post.locale === locale ? post : (post.translations.find((translation) => translation.locale === locale) ?? post);

export function confirmationEmail(locale: Locale, url: string): EmailMessage {
  const text = TEXTS[locale];
  return {
    locale,
    subject: text.confirmSubject,
    heading: text.confirmHeading,
    paragraphs: [text.confirmText],
    action: { label: text.confirmAction, url },
    footer: text.confirmFooter,
  };
}

export function announcementEmail(post: NewsletterPost, locale: Locale, unsubscribeUrl: string): EmailMessage {
  const { title, summary } = textFor(post, locale);
  return {
    locale,
    subject: title,
    heading: title,
    paragraphs: summary ? [summary] : [],
    action: { label: TEXTS[locale].read, url: postUrl(locale, post.slug) },
    footer: TEXTS[locale].footer(unsubscribeUrl),
  };
}

/** `count` is how many there are. The email lists the newest ones. */
export function digestEmail(posts: readonly NewsletterPost[], count: number, locale: Locale, unsubscribeUrl: string): EmailMessage {
  const text = TEXTS[locale];
  const items = posts.map((post) => {
    const { title, summary } = textFor(post, locale);
    return { title, text: summary ?? "", url: postUrl(locale, post.slug) };
  });
  return {
    locale,
    subject: count > 1 ? text.andMore(items[0].title, count - 1) : items[0].title,
    heading: count === 1 ? text.newThisWeek : text.newArticles(count),
    paragraphs: [],
    items,
    ...(count > items.length ? { action: { label: text.allArticles, url: `${siteConfig.url}${localePath(locale, "/blog")}` } } : {}),
    footer: text.footer(unsubscribeUrl),
  };
}
