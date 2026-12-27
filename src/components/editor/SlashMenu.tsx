"use client";

import { useEffect, useRef } from "react";

import type { EditorCommand } from "@/components/editor/lib/commands";
import { cn } from "@/lib/utils";

export const SLASH_MENU_ID = "editor-slash-menu";
export const slashOptionId = (command: EditorCommand) => `${SLASH_MENU_ID}-${command.id}`;

const COPIED_STYLES = [
  "borderLeftWidth", "borderTopWidth", "fontFamily", "fontSize", "fontWeight", "letterSpacing", "lineHeight",
  "paddingLeft", "paddingRight", "paddingTop", "tabSize", "textIndent", "wordSpacing",
] as const;

/** Where the cursor is inside a textarea, measured on an invisible copy with the same text. */
export function cursorPosition(field: HTMLTextAreaElement) {
  const styles = window.getComputedStyle(field);
  const copy = document.createElement("div");
  for (const name of COPIED_STYLES) {
    copy.style[name] = styles[name];
  }
  Object.assign(copy.style, {
    position: "absolute",
    visibility: "hidden",
    boxSizing: "border-box",
    width: `${field.clientWidth}px`,
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
  });
  copy.textContent = field.value.slice(0, field.selectionStart);
  const cursor = document.createElement("span");
  cursor.textContent = "\u200b";
  copy.append(cursor);
  document.body.append(copy);
  const position = { top: cursor.offsetTop + cursor.offsetHeight - field.scrollTop, left: cursor.offsetLeft };
  copy.remove();
  return position;
}

type SlashMenuProps = {
  readonly commands: readonly EditorCommand[];
  readonly activeIndex: number;
  readonly position: { readonly top: number; readonly left: number };
  readonly onSelect: (command: EditorCommand) => void;
};

/** The list behind "/". The focus stays in the text; the field points to the active option. */
export function SlashMenu({ commands, activeIndex, position, onSelect }: SlashMenuProps) {
  const active = useRef<HTMLLIElement>(null);
  useEffect(() => {
    // The braces matter: browsers may return a promise here, and React would call it as a cleanup.
    active.current?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex]);

  return (
    <ul
      id={SLASH_MENU_ID}
      role="listbox"
      aria-label="Insert"
      style={{ top: position.top + 4, left: Math.max(0, position.left - 8) }}
      className="absolute z-20 max-h-56 w-56 overflow-y-auto rounded-lg border border-border bg-background p-1 text-sm shadow-xl"
    >
      {commands.map((command, index) => (
        <li
          key={command.id}
          id={slashOptionId(command)}
          ref={index === activeIndex ? active : undefined}
          role="option"
          aria-selected={index === activeIndex}
          // Pressing the button must not take the focus out of the text.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onSelect(command)}
          className={cn("cursor-pointer rounded-md px-3 py-1.5", index === activeIndex && "bg-muted font-medium")}
        >
          {command.label}
        </li>
      ))}
    </ul>
  );
}
