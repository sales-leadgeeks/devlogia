import type { Locale } from "@/i18n/config";

type Entry = { readonly name: string; readonly purpose: string; readonly duration: string };

/** Everything the site puts into the browser of a visitor. Keep it complete: it is shown at `/cookies`. */
const ENTRIES: Record<Locale, { readonly headers: readonly [string, string, string]; readonly title: string; readonly intro: string; readonly entries: readonly Entry[] }> = {
  en: {
    title: "What this site stores in your browser",
    intro: "All of it is needed for something you do here. None of it is used to follow you.",
    headers: ["Name", "What it is for", "How long"],
    entries: [
      { name: "next-auth.session-token", purpose: "Keeps you signed in. Only for people with an account.", duration: "Until you sign out, at most 30 days" },
      { name: "next-auth.csrf-token, next-auth.callback-url", purpose: "Protect the sign-in form. Only on sign-in pages.", duration: "Until you close the browser" },
      { name: "devlogia-theme", purpose: "Remembers light or dark mode.", duration: "Until you clear it" },
      { name: "devlogia_saved_bookmarks", purpose: "Your list of saved articles.", duration: "Until you clear it" },
      { name: "devlogia-offline, devlogia-offline-articles", purpose: "Copies of the articles you saved, to read them without a connection.", duration: "Until you remove the article from your list" },
      { name: "devlogia-statistics", purpose: "Your answer about visit statistics, if you were asked.", duration: "Until you clear it" },
    ],
  },
  id: {
    title: "Yang disimpan situs ini di peramban Anda",
    intro: "Semuanya diperlukan untuk sesuatu yang Anda lakukan di sini. Tidak ada yang dipakai untuk mengikuti Anda.",
    headers: ["Nama", "Kegunaan", "Berapa lama"],
    entries: [
      { name: "next-auth.session-token", purpose: "Menjaga Anda tetap masuk. Hanya untuk pemilik akun.", duration: "Sampai Anda keluar, paling lama 30 hari" },
      { name: "next-auth.csrf-token, next-auth.callback-url", purpose: "Melindungi formulir masuk. Hanya di halaman masuk.", duration: "Sampai peramban ditutup" },
      { name: "devlogia-theme", purpose: "Mengingat mode terang atau gelap.", duration: "Sampai Anda menghapusnya" },
      { name: "devlogia_saved_bookmarks", purpose: "Daftar artikel yang Anda simpan.", duration: "Sampai Anda menghapusnya" },
      { name: "devlogia-offline, devlogia-offline-articles", purpose: "Salinan artikel yang Anda simpan, agar dapat dibaca tanpa koneksi.", duration: "Sampai Anda menghapus artikel itu dari daftar" },
      { name: "devlogia-statistics", purpose: "Jawaban Anda tentang statistik kunjungan, jika ditanyakan.", duration: "Sampai Anda menghapusnya" },
    ],
  },
};

export const browserStorage = (locale: Locale) => ENTRIES[locale];
