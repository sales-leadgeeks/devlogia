const PROVIDERS = {
  openai: {
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-6-luna",
    embeddingModel: "text-embedding-3-small",
    keyVariable: "OPENAI_API_KEY",
    modelVariable: "OPENAI_MODEL",
  },
  groq: {
    baseUrl: "https://api.groq.com/openai/v1",
    model: "openai/gpt-oss-120b",
    embeddingModel: null,
    keyVariable: "GROQ_API_KEY",
    modelVariable: "GROQ_MODEL",
  },
  hf: {
    baseUrl: "https://router.huggingface.co/v1",
    model: "openai/gpt-oss-120b",
    embeddingModel: "sentence-transformers/all-MiniLM-L6-v2",
    keyVariable: "HF_API_KEY",
    modelVariable: "HF_MODEL",
  },
} as const;

export type AIProviderName = keyof typeof PROVIDERS;

/** Where requests go. All providers speak the same "chat completions" protocol. */
export type AIConnection = {
  readonly provider: AIProviderName;
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
  readonly embeddingModel: string | null;
};

const read = (name: string) => process.env[name]?.trim() || undefined;

function toProviderName(value: string): AIProviderName | null {
  const name = value.trim().toLowerCase();
  const known = name === "huggingface" ? "hf" : name;
  return Object.hasOwn(PROVIDERS, known) ? (known as AIProviderName) : null;
}

function connect(provider: AIProviderName, isPrimary: boolean): AIConnection | null {
  const defaults = PROVIDERS[provider];
  // The general variables describe the main provider. Sending its key to another company would leak it.
  const general = (name: string) => (isPrimary ? read(name) : undefined);
  const apiKey = provider === "openai" ? (general("AI_API_KEY") ?? read(defaults.keyVariable)) : (read(defaults.keyVariable) ?? general("AI_API_KEY"));
  if (!apiKey) {
    return null;
  }
  const baseUrl =
    (provider === "openai" ? (read("AI_OPENAI_BASE_URL") ?? read("OPENAI_BASE_URL")) : provider === "groq" ? read("GROQ_BASE_URL") : undefined) ??
    defaults.baseUrl;
  return {
    provider,
    baseUrl: baseUrl.replace(/\/+$/, ""),
    apiKey,
    model: read(defaults.modelVariable) ?? general("AI_MODEL_WRITER") ?? general("AI_MODEL") ?? defaults.model,
    embeddingModel: general("AI_MODEL_EMBEDDING") ?? defaults.embeddingModel,
  };
}

/** The main provider, then the ones to try when it does not answer. Providers without a key are left out. */
export function aiConnections(): AIConnection[] {
  const primary = toProviderName(read("AI_PROVIDER") ?? "none");
  if (!primary) {
    return [];
  }
  const fallbacks = (read("AI_FALLBACK_PROVIDERS") ?? "").split(",").flatMap((name) => toProviderName(name) ?? []);
  return [...new Set([primary, ...fallbacks])].flatMap((provider) => connect(provider, provider === primary) ?? []);
}

/** Whether AI tools can work at all. Without a provider they are not shown. */
export const isAIConfigured = () => aiConnections().length > 0;
