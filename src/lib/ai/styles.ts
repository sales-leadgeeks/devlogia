/** Styles an article can be compared with. The description is what the model reads. */
export const STYLES = {
  guide: { label: "A technical guide", description: "a technical guide: exact, calm, step by step" },
  devlog: { label: "A personal devlog", description: "a personal devlog: first person, concrete, honest about what went wrong" },
  note: { label: "A short note", description: "a short note: one thought, short sentences, no introduction" },
} as const;

export type StyleName = keyof typeof STYLES;
