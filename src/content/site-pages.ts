import type { Locale } from "@/i18n/config";
import { siteConfig } from "@/lib/seo";

type SitePage = { readonly title: string; readonly contentMdx: string };

/**
 * What `/about`, `/privacy` and `/terms` say until somebody publishes a page with that address in the
 * console. These are templates and say so: only the owner of a site knows who runs it and which law
 * applies. `[…]` marks what they have to fill in. The privacy text describes what the software
 * stores, so it has to change when that changes.
 */
export const SITE_PAGE_SLUGS = ["about", "privacy", "terms"] as const;
export type SitePageSlug = (typeof SITE_PAGE_SLUGS)[number];

export const isSitePageSlug = (slug: unknown): slug is SitePageSlug => (SITE_PAGE_SLUGS as readonly unknown[]).includes(slug);

const { name } = siteConfig;

const PAGES: Record<Locale, Record<SitePageSlug, SitePage>> = {
  en: {
    about: {
      title: `About ${name}`,
      contentMdx: `${name} publishes articles about building software. [One or two sentences about who writes here, and for whom.]

## Who we are

[Your name or company, and why you started this site.]

## How we work

[How articles are written and checked.] If you find a mistake, tell us: there is a feedback form below every article, and a [contact page](/contact).

## The software

This site runs on Devlogia, an open-source CMS for technical blogs.`,
    },
    privacy: {
      title: "Privacy",
      contentMdx: `This page explains what this site stores about you and why.

## Who is responsible

[Name or company, postal address, email address.]

## When you read articles

The site counts how often a page is opened, which site a visitor came from, and how far they scroll. It does not store your IP address and sets no cookie for this. To count a visitor once per day, it makes a code from your IP address and your browser version. The secret for this code changes every day, so nobody can connect your visits on two days.

The server that delivers this site may keep technical logs. [Name of your hosting company, and how long it keeps logs.]

## When you write a comment

We store your name, your email address, the text and the time. Your name and the text are public. Your email address is not: we use it to recognize earlier comments and, if you asked for it, to tell you about replies. We also store codes made from your IP address and browser for a short time, to stop spam.

## When you subscribe to the newsletter

We store your email address, how often you want to hear from us, and when you confirmed it. Every email has a link to stop. [If you use an email company such as Resend, name it here.]

## When you contact us

We use what you write only to answer you.

## When you have an account

We store your name, email address, a scrambled form of your password, your settings, and when and with which browser you signed in. The articles you write show your name. You can download your data and delete your account in your account settings. Your articles and comments then stay without your name.

## How long we keep it

Single visits are deleted after [30] days; the numbers per day stay. Sent emails, unused links, and newsletter addresses that were not confirmed or have ended are deleted after [30] days. Sessions end after 30 days. The log of what was changed in the console is kept [for one year]. Articles and comments stay until somebody deletes them.

## In your browser

This site stores a few things in your browser: a cookie that keeps you signed in, light or dark mode, the articles you saved, and your answer about statistics. See [cookie settings](/cookies).

## Your rights

You can ask what we store about you, and ask us to correct or delete it. [Add the rights and the authority that apply in your country.]`,
    },
    terms: {
      title: "Terms of use",
      contentMdx: `These terms apply when you use this site.

## Who runs this site

[Name or company, postal address, email address.]

## Articles

The articles belong to their authors. You may link to them and quote from them. [Add a license if you want to allow more, for example Creative Commons.]

Code samples are examples. Check them before you use them.

## Comments

You are responsible for what you write. We remove comments that are illegal, insult people or advertise something. By sending a comment you allow us to show it below the article.

## Liability

We write with care, but we cannot promise that everything is correct or that the site is always available. [Have this section checked: what you may exclude depends on your country.]

## Changes

We can change these terms. The version on this page applies.`,
    },
  },
  id: {
    about: {
      title: `Tentang ${name}`,
      contentMdx: `${name} menerbitkan artikel tentang membangun perangkat lunak. [Satu atau dua kalimat tentang siapa yang menulis di sini, dan untuk siapa.]

## Siapa kami

[Nama Anda atau perusahaan Anda, dan alasan Anda memulai situs ini.]

## Cara kami bekerja

[Bagaimana artikel ditulis dan diperiksa.] Jika Anda menemukan kesalahan, beri tahu kami: ada formulir masukan di bawah setiap artikel, dan [halaman kontak](/id/contact).

## Perangkat lunaknya

Situs ini berjalan dengan Devlogia, CMS sumber terbuka untuk blog teknis.`,
    },
    privacy: {
      title: "Privasi",
      contentMdx: `Halaman ini menjelaskan apa yang disimpan situs ini tentang Anda dan alasannya.

## Penanggung jawab

[Nama atau perusahaan, alamat pos, alamat email.]

## Saat Anda membaca artikel

Situs ini menghitung seberapa sering sebuah halaman dibuka, dari situs mana pengunjung datang, dan sejauh mana mereka menggulir. Alamat IP Anda tidak disimpan dan tidak ada cookie untuk ini. Agar seorang pengunjung dihitung sekali per hari, situs membuat kode dari alamat IP dan versi peramban Anda. Rahasia untuk kode ini berganti setiap hari, sehingga tidak ada yang dapat menghubungkan kunjungan Anda pada dua hari.

Server yang menyajikan situs ini mungkin menyimpan catatan teknis. [Nama perusahaan hosting Anda, dan berapa lama catatan disimpan.]

## Saat Anda menulis komentar

Kami menyimpan nama, alamat email, teks, dan waktunya. Nama dan teks Anda bersifat publik. Alamat email Anda tidak: kami memakainya untuk mengenali komentar sebelumnya dan, jika Anda memintanya, untuk memberi tahu Anda tentang balasan. Kami juga menyimpan kode yang dibuat dari alamat IP dan peramban Anda selama waktu singkat, untuk menghentikan spam.

## Saat Anda berlangganan buletin

Kami menyimpan alamat email Anda, seberapa sering Anda ingin menerima kabar, dan kapan Anda mengonfirmasinya. Setiap email berisi tautan untuk berhenti. [Jika Anda memakai layanan email seperti Resend, sebutkan di sini.]

## Saat Anda menghubungi kami

Kami memakai tulisan Anda hanya untuk menjawab Anda.

## Saat Anda memiliki akun

Kami menyimpan nama, alamat email, bentuk teracak dari kata sandi, pengaturan Anda, serta kapan dan dengan peramban apa Anda masuk. Artikel yang Anda tulis menampilkan nama Anda. Anda dapat mengunduh data dan menghapus akun di pengaturan akun. Artikel dan komentar Anda kemudian tetap ada tanpa nama Anda.

## Berapa lama kami menyimpannya

Kunjungan satu per satu dihapus setelah [30] hari; angka per hari tetap disimpan. Email terkirim, tautan yang tidak dipakai, serta alamat buletin yang tidak dikonfirmasi atau sudah berhenti dihapus setelah [30] hari. Sesi berakhir setelah 30 hari. Catatan perubahan di konsol disimpan [selama satu tahun]. Artikel dan komentar tetap ada sampai seseorang menghapusnya.

## Di peramban Anda

Situs ini menyimpan beberapa hal di peramban Anda: cookie agar Anda tetap masuk, mode terang atau gelap, artikel yang Anda simpan, dan jawaban Anda tentang statistik. Lihat [pengaturan cookie](/id/cookies).

## Hak Anda

Anda dapat menanyakan apa yang kami simpan tentang Anda, dan meminta kami memperbaiki atau menghapusnya. [Tambahkan hak dan lembaga yang berlaku di negara Anda.]`,
    },
    terms: {
      title: "Ketentuan penggunaan",
      contentMdx: `Ketentuan ini berlaku saat Anda menggunakan situs ini.

## Siapa yang mengelola situs ini

[Nama atau perusahaan, alamat pos, alamat email.]

## Artikel

Artikel adalah milik penulisnya. Anda boleh menautkan dan mengutipnya. [Tambahkan lisensi jika Anda ingin mengizinkan lebih, misalnya Creative Commons.]

Contoh kode hanyalah contoh. Periksa sebelum Anda memakainya.

## Komentar

Anda bertanggung jawab atas tulisan Anda. Kami menghapus komentar yang melanggar hukum, menghina orang, atau berisi iklan. Dengan mengirim komentar, Anda mengizinkan kami menampilkannya di bawah artikel.

## Tanggung jawab

Kami menulis dengan cermat, tetapi kami tidak dapat menjanjikan bahwa semuanya benar atau bahwa situs selalu tersedia. [Minta bagian ini diperiksa: apa yang boleh Anda kecualikan bergantung pada negara Anda.]

## Perubahan

Kami dapat mengubah ketentuan ini. Versi di halaman ini yang berlaku.`,
    },
  },
};

export const sitePage = (slug: SitePageSlug, locale: Locale): SitePage => PAGES[locale][slug];
