import type { Locale } from "@/i18n/config";

type Item = { readonly title: string; readonly text: string };

/**
 * What the front page says. Every sentence describes something the software does today. When a
 * feature changes or goes away, its text changes here too.
 */
export type LandingContent = {
  readonly metaTitle: string;
  readonly metaDescription: string;
  readonly title: string;
  readonly intro: string;
  readonly read: string;
  readonly signIn: string;
  readonly docs: string;
  readonly editorAlt: string;
  readonly latest: string;
  readonly allArticles: string;
  readonly featuresTitle: string;
  readonly featuresIntro: string;
  readonly features: readonly Item[];
  readonly numbersTitle: string;
  readonly numbersText: string;
  readonly numbersAlt: string;
  readonly ownTitle: string;
  readonly own: readonly Item[];
  readonly faqTitle: string;
  readonly faq: readonly Item[];
  readonly endTitle: string;
  readonly endText: string;
};

const en: LandingContent = {
  metaTitle: "Devlogia, the open-source CMS for technical blogs",
  metaDescription:
    "Write in Markdown with a true preview, review drafts as a team, and publish to a fast site that you run yourself. With comments, a newsletter, search and translations.",
  title: "Write, review and publish on a site you own.",
  intro:
    "Devlogia is an open-source CMS for technical blogs: a Markdown editor, a review process for teams, and a fast public site. You run it on your own server.",
  read: "Read the journal",
  signIn: "Sign in to write",
  docs: "API documentation",
  editorAlt: "The Devlogia editor with a draft: title, summary and Markdown text, and buttons to hand it in, schedule or publish it",
  latest: "Latest articles",
  allArticles: "All articles",
  featuresTitle: "What is in it",
  featuresIntro: "One application, one database. You do not need plugins for any of this.",
  features: [
    {
      title: "Markdown with a true preview",
      text: "Write in Markdown and add callouts or code samples that readers can run. The preview shows exactly what readers will see. Every change is saved while you type, and you can go back to earlier versions.",
    },
    {
      title: "Drafts, reviews and schedules",
      text: "Writers hand in a draft, editors approve it or ask for changes, and the article goes live at the time you set.",
    },
    {
      title: "Made for readers",
      text: "Search that forgives typing errors, series, topics, moderated comments and a reading list. The browser can read articles aloud.",
    },
    {
      title: "Ready for search engines",
      text: "Structured data, a sitemap, feeds and preview images are made for every article.",
    },
    {
      title: "A newsletter included",
      text: "Readers confirm their address and get new articles as they appear or once a week.",
    },
    {
      title: "AI only if you want it",
      text: "Connect your own provider for drafts, summaries and translations. Nothing in a text changes until somebody accepts it, and without a provider everything else works the same.",
    },
    {
      title: "English and Indonesian",
      text: "The public site speaks both languages. Translate your articles, have the translation reviewed, and readers get the version in their language.",
    },
    {
      title: "Safe by default",
      text: "Five roles with clear permissions, two-factor sign-in, a record of every change, and an API with keys that can only do what you allow.",
    },
  ],
  numbersTitle: "Numbers without tracking people",
  numbersText:
    "See what is read, where readers come from and how far they get. Devlogia counts visits by itself, without cookies and without storing who the visitor was.",
  numbersAlt: "The analytics page with views, visitors, how many read to the end, and a chart of views per day",
  ownTitle: "Your articles stay yours",
  own: [
    {
      title: "Bring your archive",
      text: "Import from WordPress, Ghost or a folder of Markdown files. A trial run shows what will happen before anything is saved.",
    },
    {
      title: "Take everything with you",
      text: "Export the whole site as Markdown and JSON files at any time.",
    },
    {
      title: "Run it anywhere",
      text: "Use the Docker image, any server with Node.js and MySQL 8, or a host such as Vercel.",
    },
  ],
  faqTitle: "Questions",
  faq: [
    {
      title: "Can I move my blog from WordPress or Ghost?",
      text: "Yes. Upload the export file and look at the trial run. The import then creates the articles, pages and topics, takes approved comments along, and copies the images to your storage. You can repeat it without getting anything twice.",
    },
    {
      title: "What do I need to run it?",
      text: "Node.js and a MySQL 8 database, or Docker, which can start both. Redis helps when you run several copies of the application. Email needs an account with Resend.",
    },
    {
      title: "Does it work for a team?",
      text: "Yes. An administrator invites people by email and gives them a role: viewer, writer, editor, administrator or owner. Writers see their own drafts, editors decide what goes live.",
    },
    {
      title: "Do I have to use AI?",
      text: "No. The AI tools appear only when you connect a provider. You can also set a budget per person.",
    },
    {
      title: "What does it cost?",
      text: "Nothing. Devlogia is open source under the MIT license. You pay for your server, and for an email or AI provider if you use one.",
    },
  ],
  endTitle: "See what it looks like in use",
  endText: "The journal on this site is written and published with Devlogia.",
};

const id: LandingContent = {
  metaTitle: "Devlogia, CMS sumber terbuka untuk blog teknis",
  metaDescription:
    "Menulis dengan Markdown dan pratinjau yang akurat, meninjau draf bersama tim, dan menerbitkan ke situs cepat yang Anda jalankan sendiri. Dilengkapi komentar, buletin, pencarian, dan terjemahan.",
  title: "Tulis, tinjau, dan terbitkan di situs milik Anda sendiri.",
  intro:
    "Devlogia adalah CMS sumber terbuka untuk blog teknis: editor Markdown, proses tinjauan untuk tim, dan situs publik yang cepat. Anda menjalankannya di server sendiri.",
  read: "Baca jurnal",
  signIn: "Masuk untuk menulis",
  docs: "Dokumentasi API",
  editorAlt: "Editor Devlogia dengan sebuah draf: judul, ringkasan, dan teks Markdown, serta tombol untuk mengajukan, menjadwalkan, atau menerbitkannya",
  latest: "Artikel terbaru",
  allArticles: "Semua artikel",
  featuresTitle: "Apa saja isinya",
  featuresIntro: "Satu aplikasi, satu basis data. Semua ini tidak memerlukan plugin.",
  features: [
    {
      title: "Markdown dengan pratinjau yang akurat",
      text: "Tulis dengan Markdown dan tambahkan catatan atau contoh kode yang dapat dijalankan pembaca. Pratinjau menampilkan persis yang akan dilihat pembaca. Setiap perubahan disimpan selagi Anda mengetik, dan Anda dapat kembali ke versi sebelumnya.",
    },
    {
      title: "Draf, tinjauan, dan jadwal",
      text: "Penulis menyerahkan draf, editor menyetujui atau meminta perubahan, dan artikel terbit pada waktu yang Anda tentukan.",
    },
    {
      title: "Dibuat untuk pembaca",
      text: "Pencarian yang memaklumi salah ketik, seri, topik, komentar yang dimoderasi, dan daftar bacaan. Peramban dapat membacakan artikel.",
    },
    {
      title: "Siap untuk mesin pencari",
      text: "Data terstruktur, peta situs, umpan, dan gambar pratinjau dibuat untuk setiap artikel.",
    },
    {
      title: "Sudah termasuk buletin",
      text: "Pembaca mengonfirmasi alamatnya dan menerima artikel baru begitu terbit atau seminggu sekali.",
    },
    {
      title: "AI hanya jika Anda mau",
      text: "Hubungkan penyedia Anda sendiri untuk draf, rangkuman, dan terjemahan. Teks tidak berubah sebelum seseorang menyetujuinya, dan tanpa penyedia pun semua yang lain tetap berfungsi.",
    },
    {
      title: "Inggris dan Indonesia",
      text: "Situs publik tersedia dalam dua bahasa. Terjemahkan artikel Anda, minta terjemahannya ditinjau, dan pembaca mendapat versi dalam bahasanya.",
    },
    {
      title: "Aman sejak awal",
      text: "Lima peran dengan izin yang jelas, masuk dengan dua langkah, catatan setiap perubahan, dan API dengan kunci yang hanya dapat melakukan apa yang Anda izinkan.",
    },
  ],
  numbersTitle: "Angka tanpa melacak orang",
  numbersText:
    "Lihat apa yang dibaca, dari mana pembaca datang, dan sejauh mana mereka membaca. Devlogia menghitung kunjungan sendiri, tanpa cookie dan tanpa menyimpan siapa pengunjungnya.",
  numbersAlt: "Halaman analitik dengan tayangan, pengunjung, berapa yang membaca sampai akhir, dan grafik tayangan per hari",
  ownTitle: "Artikel Anda tetap milik Anda",
  own: [
    {
      title: "Bawa arsip Anda",
      text: "Impor dari WordPress, Ghost, atau folder berisi berkas Markdown. Uji coba menunjukkan apa yang akan terjadi sebelum ada yang disimpan.",
    },
    {
      title: "Bawa pulang semuanya",
      text: "Ekspor seluruh situs sebagai berkas Markdown dan JSON kapan saja.",
    },
    {
      title: "Jalankan di mana saja",
      text: "Gunakan image Docker, server apa pun dengan Node.js dan MySQL 8, atau layanan seperti Vercel.",
    },
  ],
  faqTitle: "Pertanyaan",
  faq: [
    {
      title: "Bisakah saya memindahkan blog dari WordPress atau Ghost?",
      text: "Bisa. Unggah berkas ekspor dan periksa hasil uji cobanya. Setelah itu impor membuat artikel, halaman, dan topik, membawa komentar yang disetujui, serta menyalin gambar ke penyimpanan Anda. Anda dapat mengulanginya tanpa mendapat salinan ganda.",
    },
    {
      title: "Apa yang saya perlukan untuk menjalankannya?",
      text: "Node.js dan basis data MySQL 8, atau Docker yang dapat menjalankan keduanya. Redis berguna jika Anda menjalankan beberapa salinan aplikasi. Email memerlukan akun Resend.",
    },
    {
      title: "Apakah cocok untuk tim?",
      text: "Ya. Administrator mengundang orang lewat email dan memberi peran: pembaca, penulis, editor, administrator, atau pemilik. Penulis melihat drafnya sendiri, editor memutuskan apa yang terbit.",
    },
    {
      title: "Apakah saya harus memakai AI?",
      text: "Tidak. Alat AI hanya muncul jika Anda menghubungkan penyedia. Anda juga dapat menetapkan batas pemakaian per orang.",
    },
    {
      title: "Berapa biayanya?",
      text: "Gratis. Devlogia adalah perangkat lunak sumber terbuka dengan lisensi MIT. Anda membayar server Anda, serta penyedia email atau AI jika menggunakannya.",
    },
  ],
  endTitle: "Lihat hasilnya",
  endText: "Jurnal di situs ini ditulis dan diterbitkan dengan Devlogia.",
};

const CONTENT: Record<Locale, LandingContent> = { en, id };

export const landingContent = (locale: Locale) => CONTENT[locale];
