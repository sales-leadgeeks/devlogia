"use client";

import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

import { DialogMessages } from "@/components/ui/dialog-messages";
import { useTranslator } from "@/i18n/client";
import { cn } from "@/lib/utils";

const SIZES = { sm: "max-w-md", md: "max-w-xl", lg: "max-w-3xl", xl: "max-w-5xl" } as const;

type DialogProps = {
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly onClose: () => void;
  readonly children?: ReactNode;
  readonly footer?: ReactNode;
  readonly size?: keyof typeof SIZES;
  /** For questions that need an answer before anything else can happen. */
  readonly isAlert?: boolean;
  readonly className?: string;
};

/**
 * The one modal dialog. Render it while it should be open. It uses the native `<dialog>`: the
 * browser makes the rest of the page inert, keeps the focus inside, closes on Escape and gives the
 * focus back to the element that had it. The focus starts in the first field, or on the close button
 * when there is none.
 */
export function Dialog({ title, description, onClose, children, footer, size = "md", isAlert, className }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const t = useTranslator();

  // A layout effect also runs its cleanup before the element leaves the page, which is the last
  // moment the browser can still return the focus.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    dialog?.querySelector<HTMLElement>("input:not([type=hidden], [tabindex='-1']), textarea, select")?.focus();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      role={isAlert ? "alertdialog" : undefined}
      aria-modal="true"
      aria-labelledby={`${id}-title`}
      aria-describedby={description ? `${id}-description` : undefined}
      onCancel={(event) => {
        // File inputs inside the dialog send a bubbling event of the same name.
        if (event.target === event.currentTarget) {
          event.preventDefault();
          onClose();
        }
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isAlert) {
          onClose();
        }
      }}
      className={cn(
        "m-auto w-[calc(100%-2rem)] rounded-2xl border border-border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/60",
        SIZES[size],
        className,
      )}
    >
      {/* In low windows, for example with a zoom of 400%, everything scrolls together. Otherwise a strip is left. */}
      <div className="flex max-h-[85dvh] flex-col [@media(max-height:30rem)]:block [@media(max-height:30rem)]:max-h-[92dvh] [@media(max-height:30rem)]:overflow-y-auto">
        <header className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div className="min-w-0 space-y-1">
            <h2 id={`${id}-title`} className="text-base font-semibold leading-6">
              {title}
            </h2>
            {description ? (
              <div id={`${id}-description`} className="text-sm text-muted-foreground">
                {description}
              </div>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("close")}
            className="-mr-1.5 -mt-1 inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
              <path d="M3.5 3.5l9 9m0-9l-9 9" />
            </svg>
          </button>
        </header>
        {children ? <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 text-sm">{children}</div> : null}
        <DialogMessages />
        {footer ? (
          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-5 py-3">{footer}</footer>
        ) : null}
      </div>
    </dialog>
  );
}
