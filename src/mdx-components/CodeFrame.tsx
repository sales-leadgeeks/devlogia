import { isValidElement, type ComponentPropsWithoutRef, type ReactElement, type ReactNode } from "react";

/** The language and the text of a code block, from the elements that Markdown made of it. */
export function readCode(children: ReactNode): { language: string; code: string } {
  const { className, children: content } = isValidElement(children)
    ? (children as ReactElement<{ className?: string; children?: ReactNode }>).props
    : { className: undefined, children };
  return {
    language: /language-([\w+#-]+)/.exec(className ?? "")?.[1].toLowerCase() ?? "code",
    code: typeof content === "string" ? content : Array.isArray(content) ? content.join("") : "",
  };
}

type CodeFrameProps = ComponentPropsWithoutRef<"pre"> & {
  readonly language: string;
  /** What a screen reader calls the region. */
  readonly label: string;
  readonly actions?: ReactNode;
  readonly output?: ReactNode;
};

/** How code looks, with or without the buttons that need a script. */
export function CodeFrame({ language, label, actions, output, children, ...props }: CodeFrameProps) {
  return (
    <div className="group relative my-6 overflow-hidden rounded-2xl border border-border/80 bg-muted/40 shadow-md transition hover:border-border">
      <div className="flex items-center justify-between border-b border-border/60 bg-muted/70 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2">
          <span className="flex h-2.5 w-2.5 rounded-full bg-red-400/80" />
          <span className="flex h-2.5 w-2.5 rounded-full bg-amber-400/80" />
          <span className="flex h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
          <span className="ml-2 font-mono font-semibold uppercase tracking-wider text-muted-foreground">{language}</span>
        </div>
        {actions}
      </div>
      <pre
        // Long lines scroll, and scrolling has to work without a mouse.
        tabIndex={0}
        role="region"
        aria-label={label}
        {...props}
        className="m-0! overflow-x-auto rounded-none! bg-transparent! p-4! font-mono text-[0.8125rem]! leading-relaxed! text-foreground! [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-[length:inherit] [&_code]:font-normal"
      >
        {children}
      </pre>
      {output}
    </div>
  );
}
