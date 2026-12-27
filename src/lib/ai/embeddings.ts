import { z } from "zod";

import { aiConnections, type AIConnection } from "@/lib/ai/config";
import { fetchWithRetry } from "@/lib/ai/request";
import { logger } from "@/lib/logger";

const HF_EMBEDDING_ENDPOINT = "https://router.huggingface.co/hf-inference/models";

export type EmbeddingVector = number[];

export type EmbeddingResponse = {
  vector: EmbeddingVector;
  model: string;
  provider: string;
};

export type EmbeddingOptions = {
  model?: string;
  signal?: AbortSignal;
};

function normalizeVector(vector: EmbeddingVector): EmbeddingVector {
  const norm = Math.hypot(...vector);
  if (!isFinite(norm) || norm === 0) {
    return vector.map(() => 0);
  }
  return vector.map((value) => value / norm);
}

function sanitizeText(text: string) {
  return text.replace(/\s+/g, " ").trim();
}

const vectorSchema = z.array(z.number()).min(1);

/** Asks a provider for one vector. OpenAI's protocol and Hugging Face's answer in different forms. */
async function requestEmbedding({ provider, baseUrl, apiKey }: AIConnection, model: string, text: string, signal?: AbortSignal) {
  const isHF = provider === "hf";
  const response = await fetchWithRetry(
    isHF ? `${HF_EMBEDDING_ENDPOINT}/${model}/pipeline/feature-extraction` : `${baseUrl}/embeddings`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      signal,
      body: JSON.stringify(isHF ? { inputs: text } : { input: text, model }),
    },
    { timeoutMs: 20_000, retries: 2 },
  );
  if (!response.ok) {
    throw new Error(`Status ${response.status}`);
  }
  const data = (await response.json()) as { data?: Array<{ embedding?: unknown }> } | unknown[];
  return vectorSchema.parse(Array.isArray(data) ? (Array.isArray(data[0]) ? data[0] : data) : data.data?.[0]?.embedding);
}

const embeddingConnection = () => aiConnections().find(({ embeddingModel }) => embeddingModel !== null);

/** Whether a provider that can create embeddings is configured. */
export const isEmbeddingEnabled = () => embeddingConnection() !== undefined;

/**
 * The meaning of a text as a vector, or null when no provider is configured or it did not answer.
 * There is no substitute: comparing anything else, such as hashes, gives results that look
 * plausible and mean nothing. Callers use shared tags and full-text similarity instead.
 */
export async function generateEmbedding(text: string, options?: EmbeddingOptions): Promise<EmbeddingResponse | null> {
  const cleaned = sanitizeText(text);
  const connection = embeddingConnection();
  const model = options?.model ?? connection?.embeddingModel;
  if (!cleaned || !connection || !model) {
    return null;
  }
  try {
    return { vector: normalizeVector(await requestEmbedding(connection, model, cleaned, options?.signal)), model, provider: connection.provider };
  } catch (error) {
    logger.warn({ provider: connection.provider, model, reason: (error as Error).message }, "The embedding provider did not answer");
    return null;
  }
}

type StoredEmbedding = { readonly vector: unknown; readonly provider: string } | null | undefined;

/**
 * The vector of a stored embedding, or [] when there is none. Earlier versions stored numbers derived
 * from a hash with the provider "local". They carry no meaning and count as missing.
 */
export function readEmbedding(embedding: StoredEmbedding): EmbeddingVector {
  return embedding && embedding.provider !== "local" ? deserializeVector(embedding.vector) : [];
}

export function cosineSimilarity(a: EmbeddingVector, b: EmbeddingVector) {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const av = a[i];
    const bv = b[i];
    dot += av * bv;
    normA += av * av;
    normB += bv * bv;
  }
  if (normA === 0 || normB === 0) {
    return 0;
  }
  return dot / Math.sqrt(normA * normB);
}

export function averageVectors(vectors: EmbeddingVector[]): EmbeddingVector {
  if (!vectors.length) {
    return [];
  }
  const dimension = vectors[0]?.length ?? 0;
  if (!dimension) {
    return [];
  }
  const accumulator = new Array<number>(dimension).fill(0);
  for (const vector of vectors) {
    if (vector.length !== dimension) {
      continue;
    }
    for (let i = 0; i < dimension; i += 1) {
      accumulator[i] += vector[i];
    }
  }
  return normalizeVector(accumulator.map((value) => value / vectors.length));
}

export function serializeVector(vector: EmbeddingVector) {
  return vector.map((value) => Number(value.toFixed(6)));
}

export function deserializeVector(value: unknown): EmbeddingVector {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.map((entry) => {
    const num = Number(entry);
    return Number.isFinite(num) ? num : 0;
  });
}
