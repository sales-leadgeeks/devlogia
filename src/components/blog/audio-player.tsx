"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { useTranslator } from "@/i18n/client";
import { useIsHydrated } from "@/lib/hooks/use-is-hydrated";
import { readSpeechParts, type SpeechPart } from "@/lib/tts/article-text";

type AudioArticlePlayerProps = {
  readonly title: string;
  /** The element that holds the article. Its text is read when somebody presses play. */
  readonly articleId: string;
  readonly minutes: number;
};

type Status = "idle" | "playing" | "paused";

const RATES = [0.75, 1, 1.25, 1.5, 2];

/**
 * Reads the article aloud with the voices of the browser. The text goes out in short parts: some
 * browsers stop after about 15 seconds of one text, and parts make it possible to jump.
 */
export function AudioArticlePlayer({ title, articleId, minutes }: AudioArticlePlayerProps) {
  const t = useTranslator();
  const isHydrated = useIsHydrated();
  const [status, setStatus] = useState<Status>("idle");
  const [progress, setProgress] = useState(0);
  const [rate, setRate] = useState(1);
  const [voices, setVoices] = useState<readonly SpeechSynthesisVoice[]>([]);
  const [voiceName, setVoiceName] = useState("");
  const [hasFailed, setHasFailed] = useState(false);

  const partsRef = useRef<readonly SpeechPart[]>([]);
  const positionRef = useRef(0);
  /** Grows with every start and stop, so that events of an earlier run are ignored. */
  const runRef = useRef(0);
  const sectionRef = useRef<HTMLElement>(null);
  const playButtonRef = useRef<HTMLButtonElement>(null);
  /** Set when the controls go away while one of them has the focus. */
  const hadFocusRef = useRef(false);

  const finish = useCallback(() => {
    hadFocusRef.current = sectionRef.current?.contains(document.activeElement) ?? false;
    setStatus("idle");
  }, []);
  useEffect(() => {
    if (status === "idle" && hadFocusRef.current) {
      hadFocusRef.current = false;
      playButtonRef.current?.focus();
    }
  }, [status]);

  const isSupported = isHydrated && "speechSynthesis" in window;

  useEffect(() => {
    if (!("speechSynthesis" in window)) {
      return;
    }
    const synthesis = window.speechSynthesis;
    const readVoices = () => setVoices(synthesis.getVoices());
    // Most browsers load the voices in the background and announce them.
    const timer = setTimeout(readVoices, 0);
    synthesis.addEventListener("voiceschanged", readVoices);
    return () => {
      clearTimeout(timer);
      synthesis.removeEventListener("voiceschanged", readVoices);
      synthesis.cancel();
    };
  }, []);

  const speakFrom = useCallback(
    (start: number, options: { rate: number; voiceName: string }) => {
      const synthesis = window.speechSynthesis;
      const run = ++runRef.current;
      const voice = synthesis.getVoices().find(({ name }) => name === options.voiceName);
      synthesis.cancel();

      const speak = (index: number) => {
        const part = partsRef.current[index];
        positionRef.current = index;
        setProgress(part ? part.start : 1);
        if (!part) {
          finish();
          return;
        }
        const utterance = new SpeechSynthesisUtterance(part.text);
        utterance.rate = options.rate;
        // The article can be in another language than the page around it.
        utterance.lang = voice?.lang ?? document.getElementById(articleId)?.lang ?? document.documentElement.lang;
        utterance.voice = voice ?? null;
        utterance.onend = () => {
          if (run === runRef.current) {
            speak(index + 1);
          }
        };
        utterance.onerror = () => {
          if (run === runRef.current) {
            finish();
            setHasFailed(true);
          }
        };
        synthesis.speak(utterance);
      };

      setHasFailed(false);
      setStatus("playing");
      speak(start);
    },
    [articleId, finish],
  );

  function play() {
    if (partsRef.current.length === 0) {
      partsRef.current = readSpeechParts(title, document.getElementById(articleId));
    }
    speakFrom(progress >= 1 ? 0 : positionRef.current, { rate, voiceName });
  }

  function halt(next: "idle" | "paused") {
    runRef.current += 1;
    window.speechSynthesis.cancel();
    if (next === "paused") {
      setStatus("paused");
    } else {
      finish();
      positionRef.current = 0;
      setProgress(0);
    }
  }

  function seek(target: number) {
    const parts = partsRef.current;
    const index = Math.max(0, parts.findLastIndex((part) => part.start <= target));
    positionRef.current = index;
    setProgress(parts[index]?.start ?? 0);
    if (status === "playing") {
      speakFrom(index, { rate, voiceName });
    }
  }

  function change(options: { rate?: number; voiceName?: string }) {
    const next = { rate, voiceName, ...options };
    setRate(next.rate);
    setVoiceName(next.voiceName);
    if (status === "playing") {
      speakFrom(positionRef.current, next);
    }
  }

  if (isHydrated && !isSupported) {
    return null;
  }

  return (
    <section ref={sectionRef} aria-label={t("listen.label")} className="rounded-2xl border border-border bg-card px-4 py-3">
      <div className="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-3">
        <Button
          ref={playButtonRef}
          type="button"
          size="sm"
          disabled={!isSupported}
          onClick={status === "playing" ? () => halt("paused") : play}
          className="gap-2 rounded-full"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-3.5 fill-current">
            <path d={status === "playing" ? "M6 19h4V5H6v14zm8-14v14h4V5h-4z" : "M8 5v14l11-7z"} />
          </svg>
          {t(status === "playing" ? "listen.pause" : status === "paused" ? "listen.resume" : "listen.start")}
        </Button>
        {status === "idle" ? (
          <p className="text-sm text-muted-foreground">{t("listen.about", { minutes })}</p>
        ) : (
          <>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(progress * 100)}
              onChange={(event) => seek(Number(event.target.value) / 100)}
              aria-label={t("listen.position")}
              className="h-6 min-w-32 flex-1 cursor-pointer accent-primary"
            />
            <Select
              aria-label={t("listen.speed")}
              value={rate}
              onChange={(event) => change({ rate: Number(event.target.value) })}
              className="h-9 w-24"
            >
              {RATES.map((value) => (
                <option key={value} value={value}>
                  {value}×
                </option>
              ))}
            </Select>
            {voices.length > 1 ? (
              <Select
                aria-label={t("listen.voice")}
                value={voiceName}
                onChange={(event) => change({ voiceName: event.target.value })}
                className="h-9 w-40"
              >
                <option value="">{t("listen.defaultVoice")}</option>
                {voices.map((voice) => (
                  <option key={voice.voiceURI} value={voice.name}>
                    {voice.name} ({voice.lang})
                  </option>
                ))}
              </Select>
            ) : null}
            <Button type="button" size="sm" variant="ghost" onClick={() => halt("idle")}>
              {t("listen.stop")}
            </Button>
          </>
        )}
      </div>
      {hasFailed ? (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {t("listen.failed")}
        </p>
      ) : null}
    </section>
  );
}
