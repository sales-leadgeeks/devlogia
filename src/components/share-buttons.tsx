"use client";

import { useCallback, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { useTranslator } from "@/i18n/client";

type ShareButtonsProps = {
  url: string;
  title: string;
};

function openPopup(url: string) {
  const width = 600;
  const height = 540;
  const left = typeof window !== "undefined" ? window.screenX + (window.outerWidth - width) / 2 : 0;
  const top = typeof window !== "undefined" ? window.screenY + (window.outerHeight - height) / 2 : 0;
  window.open(url, "_blank", `noopener,noreferrer,width=${width},height=${height},left=${left},top=${top}`);
}

export function ShareButtons({ url, title }: ShareButtonsProps) {
  const t = useTranslator();
  const [copied, setCopied] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);

  const shareTargets = useMemo(() => {
    const encodedUrl = encodeURIComponent(url);
    const encodedTitle = encodeURIComponent(title);

    return {
      x: `https://twitter.com/intent/tweet?url=${encodedUrl}&text=${encodedTitle}`,
      linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`,
    };
  }, [title, url]);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(url);
      setHasFailed(false);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
      setHasFailed(true);
    }
  }, [url]);

  return (
    <div className="flex flex-wrap gap-3">
      <Button type="button" variant="outline" onClick={handleCopy}>
        {t(copied ? "code.copied" : "post.copy")}
      </Button>
      <Button
        type="button"
        variant="outline"
        onClick={() => openPopup(shareTargets.x)}
        aria-label={t("post.shareOn", { service: "X" })}
      >
        X
      </Button>
      <Button
        type="button"
        variant="outline"
        onClick={() => openPopup(shareTargets.linkedin)}
        aria-label={t("post.shareOn", { service: "LinkedIn" })}
      >
        LinkedIn
      </Button>
      <p role="status" className={hasFailed ? "w-full text-sm text-muted-foreground" : "sr-only"}>
        {copied ? t("post.copied") : hasFailed ? t("post.copyFailed") : ""}
      </p>
    </div>
  );
}
