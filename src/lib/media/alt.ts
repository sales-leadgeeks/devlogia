/** Phones and cameras name files like this. Such a name describes nothing. */
const MEANINGLESS_NAME = /^(img|image|dsc|photo|screenshot|picture|unnamed|download)?[\s\d_.-]*$/i;

/** A first alternative text from a file name, or "" when the name says nothing about the picture. */
export function altFromFileName(name: string) {
  const words = name
    .replace(/\.[^/.]+$/, "")
    .replace(/[-_]+/g, " ")
    .trim();
  return MEANINGLESS_NAME.test(words) ? "" : words;
}
