"use client";

import React, { useState } from "react";

import { useTranslator } from "@/i18n/client";
import { runInSandbox, type CodeResult } from "@/lib/client/code-runner";

/** Types are removed with a few patterns. Samples that need a compiler show its absence as an error. */
function stripTypes(code: string) {
  return code
    .replace(/:\s*(string|number|boolean|any|void|unknown|never|object|Array<[^>]+>|Record<[^>]+>)/g, "")
    .replace(/interface\s+\w+\s*\{[^}]*\}/g, "")
    .replace(/type\s+\w+\s*=[^;]+;/g, "");
}

export function InteractiveCodeBlock({ children, ...props }: React.ComponentPropsWithoutRef<"pre">) {
  const t = useTranslator();
  const [copied, setCopied] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [result, setResult] = useState<CodeResult | null>(null);

  // Extract raw text and language from children structure
  let codeString = "";
  let language = "code";

  if (React.isValidElement(children)) {
    const childProps = children.props as { className?: string; children?: React.ReactNode };
    const classMatch = childProps?.className?.match(/language-(\w+)/);
    if (classMatch?.[1]) {
      language = classMatch[1].toLowerCase();
    }
    if (typeof childProps?.children === "string") {
      codeString = childProps.children;
    } else if (Array.isArray(childProps?.children)) {
      codeString = childProps.children.join("");
    }
  } else if (typeof children === "string") {
    codeString = children;
  }

  const isExecutable = ["js", "javascript", "ts", "typescript"].includes(language);

  const handleCopy = async () => {
    const textToCopy = codeString.trim();
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback
    }
  };

  const handleRunCode = async () => {
    setIsRunning(true);
    const isTypeScript = language === "ts" || language === "typescript";
    setResult(await runInSandbox(isTypeScript ? stripTypes(codeString) : codeString));
    setIsRunning(false);
  };

  return (
    <div className="group relative my-6 overflow-hidden rounded-2xl border border-border/80 bg-muted/40 shadow-md transition hover:border-border">
      {/* Code Header Bar */}
      <div className="flex items-center justify-between border-b border-border/60 bg-muted/70 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2">
          <span className="flex h-2.5 w-2.5 rounded-full bg-red-400/80" />
          <span className="flex h-2.5 w-2.5 rounded-full bg-amber-400/80" />
          <span className="flex h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
          <span className="ml-2 font-mono font-semibold uppercase tracking-wider text-muted-foreground">
            {language}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {isExecutable ? (
            <button
              type="button"
              onClick={() => void handleRunCode()}
              disabled={isRunning || !codeString.trim()}
              className="flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-500/25 dark:text-emerald-300"
            >
              <span>{t(isRunning ? "code.running" : "code.run")}</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1 rounded-lg border border-border/70 bg-background/80 px-2.5 py-1 text-xs font-medium text-muted-foreground transition hover:border-primary/50 hover:text-foreground shadow-sm"
          >
            <span>{t(copied ? "code.copied" : "code.copy")}</span>
          </button>
        </div>
      </div>

      {/* Code Content View */}
      <pre
        // Long lines scroll, and scrolling has to work without a mouse.
        tabIndex={0}
        role="region"
        aria-label={t("code.label", { language })}
        {...props}
        className="m-0! overflow-x-auto rounded-none! bg-transparent! p-4! font-mono text-[0.8125rem]! leading-relaxed! text-foreground! [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-[length:inherit] [&_code]:font-normal"
      >
        {children}
      </pre>

      {/* Console Execution Output Drawer */}
      {result ? (
        <div
          role="status"
          className="border-t border-border/80 bg-black/90 p-4 font-mono text-xs text-emerald-300"
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-2 text-[11px] text-gray-400">
            <div className="flex items-center gap-2">
              <span className="font-bold text-white">{t("code.output")}</span>
              <span>· {Math.round(result.durationMs * 10) / 10} ms</span>
            </div>
            <button
              type="button"
              onClick={() => setResult(null)}
              className="text-gray-400 hover:text-white"
            >
              {t("code.clear")}
            </button>
          </div>

          <div className="mt-3 space-y-1.5 max-h-48 overflow-y-auto">
            {result.logs.length === 0 && !result.error ? (
              <p className="italic text-gray-400">{t("code.empty")}</p>
            ) : null}

            {result.logs.map((log, index) => (
              <div
                key={index}
                className={`flex gap-2 whitespace-pre-wrap break-all ${
                  log.type === "error"
                    ? "text-red-300"
                    : log.type === "warn"
                      ? "text-amber-300"
                      : "text-emerald-300"
                }`}
              >
                <span aria-hidden="true" className="select-none text-gray-400">&gt;</span>
                <span>{log.text}</span>
              </div>
            ))}

            {result.error ? (
              <div className="mt-1 font-semibold text-red-300">
                {t("error.code")}: {result.error}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
