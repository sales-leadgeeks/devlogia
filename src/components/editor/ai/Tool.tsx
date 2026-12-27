import type { ReactNode } from "react";

type ToolProps = { readonly title: string; readonly hint: string; readonly children: ReactNode };

/** One of the AI tools. They share a name, so opening one closes the others. */
export function Tool({ title, hint, children }: ToolProps) {
  return (
    <details name="ai-tools" className="border-t border-border pt-3">
      <summary className="cursor-pointer text-sm font-medium">{title}</summary>
      <div className="mt-3 space-y-3">
        <p className="text-xs text-muted-foreground">{hint}</p>
        {children}
      </div>
    </details>
  );
}

/** A text the model wrote. It is shown as plain text, so nothing in it can load or run. */
export function Suggestion({ label, children }: { readonly label: string; readonly children: string }) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-background p-3 text-sm leading-6">
        {children}
      </p>
    </div>
  );
}
