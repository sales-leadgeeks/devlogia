"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { AIBudget } from "@/lib/ai/budget";
import { readEvents, type AIEvent } from "@/lib/ai/events";
import { ApiError } from "@/lib/client/fetch-json";

type Done = Extract<AIEvent, { type: "done" }>;

type State = {
  readonly status: "idle" | "writing" | "finished";
  readonly text: string;
  readonly error: string | null;
  readonly done: Done | null;
};

const IDLE: State = { status: "idle", text: "", error: null, done: null };

async function openStream(body: unknown, signal: AbortSignal) {
  const response = await fetch("/api/ai/writer", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    const problem = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new ApiError(problem?.error ?? `Request failed (${response.status})`, response.status, problem);
  }
  return response;
}

/** Text that appears while the model writes it. What arrived before somebody pressed Stop stays. */
export function useAiText(onBudget: (budget: AIBudget) => void) {
  const [state, setState] = useState<State>(IDLE);
  const running = useRef<AbortController | null>(null);

  const stop = useCallback(() => running.current?.abort(), []);
  useEffect(() => stop, [stop]);

  const start = useCallback(
    async (body: unknown) => {
      stop();
      const controller = new AbortController();
      running.current = controller;
      const change = (next: (current: State) => State) => {
        if (running.current === controller) {
          setState(next);
        }
      };
      setState({ ...IDLE, status: "writing" });
      try {
        for await (const event of readEvents(await openStream(body, controller.signal))) {
          if (event.type === "text") {
            change((current) => ({ ...current, text: current.text + event.text }));
          } else if (event.type === "error") {
            change((current) => ({ ...current, error: event.error }));
          } else {
            change((current) => ({ ...current, done: event }));
            onBudget(event.budget);
          }
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          const message = error instanceof ApiError ? error.message : "The connection broke. Try again.";
          change((current) => ({ ...current, error: message }));
        }
      }
      change((current) => ({ ...current, status: "finished" }));
    },
    [onBudget, stop],
  );

  const clear = useCallback(() => {
    stop();
    running.current = null;
    setState(IDLE);
  }, [stop]);

  return { ...state, start, stop, clear };
}
