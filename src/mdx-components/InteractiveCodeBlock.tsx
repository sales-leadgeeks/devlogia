"use client";

import { useRef, useState, type ComponentPropsWithoutRef } from "react";

import { useTranslator } from "@/i18n/client";
import { runInSandbox, type CodeResult } from "@/lib/client/code-runner";
import { CodeFrame, readCode } from "@/mdx-components/CodeFrame";

/** Types are removed with a few patterns. Samples that need a compiler show its absence as an error. */
function stripTypes(code: string) {
  return code
    .replace(/:\s*(string|number|boolean|any|void|unknown|never|object|Array<[^>]+>|Record<[^>]+>)/g, "")
    .replace(/interface\s+\w+\s*\{[^}]*\}/g, "")
    .replace(/type\s+\w+\s*=[^;]+;/g, "");
}

export function InteractiveCodeBlock({ children, ...props }: ComponentPropsWithoutRef<"pre">) {
  const t = useTranslator();
  const [copied, setCopied] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [result, setResult] = useState<CodeResult | null>(null);
  const runButton = useRef<HTMLButtonElement>(null);

  const { language, code } = readCode(children);
  const isExecutable = ["js", "javascript", "ts", "typescript"].includes(language);

  const handleCopy = async () => {
    const textToCopy = code.trim();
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
    if (isRunning || !code.trim()) return;
    setIsRunning(true);
    const isTypeScript = language === "ts" || language === "typescript";
    setResult(await runInSandbox(isTypeScript ? stripTypes(code) : code));
    setIsRunning(false);
  };

  const clear = () => {
    setResult(null);
    runButton.current?.focus();
  };

  return (
    <CodeFrame
      language={language}
      label={t("code.label", { language })}
      {...props}
      actions={
        // The article may be in another language than the page.
        <div lang={t.locale} className="flex items-center gap-2">
          {isExecutable ? (
            <button
              ref={runButton}
              type="button"
              onClick={() => void handleRunCode()}
              // Not `disabled`, which would take the focus away from it.
              aria-disabled={isRunning || !code.trim()}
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
          <span role="status" className="sr-only">
            {copied ? t("code.copied") : ""}
          </span>
        </div>
      }
      output={
        result ? (
          <div role="status" lang={t.locale} className="border-t border-border/80 bg-black/90 p-4 font-mono text-xs text-emerald-300">
            <div className="flex items-center justify-between border-b border-white/10 pb-2 text-[11px] text-gray-400">
              <div className="flex items-center gap-2">
                <span className="font-bold text-white">{t("code.output")}</span>
                <span>· {Math.round(result.durationMs * 10) / 10} ms</span>
              </div>
              <button type="button" onClick={clear} className="text-gray-400 hover:text-white">
                {t("code.clear")}
              </button>
            </div>

            <div className="mt-3 space-y-1.5 max-h-48 overflow-y-auto">
              {result.logs.length === 0 && !result.error ? <p className="italic text-gray-400">{t("code.empty")}</p> : null}

              {result.logs.map((log, index) => (
                <div
                  key={index}
                  className={`flex gap-2 whitespace-pre-wrap break-all ${
                    log.type === "error" ? "text-red-300" : log.type === "warn" ? "text-amber-300" : "text-emerald-300"
                  }`}
                >
                  <span aria-hidden="true" className="select-none text-gray-400">
                    &gt;
                  </span>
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
        ) : null
      }
    >
      {children}
    </CodeFrame>
  );
}
