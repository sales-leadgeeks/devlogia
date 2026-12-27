"use client";

import { useState, type ChangeEvent, type ClipboardEvent, type DragEvent, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";

import { useEditorPreview } from "@/components/editor/hooks/useEditorPreview";
import { useImageUpload, type UploadedImage } from "@/components/editor/hooks/useImageUpload";
import type { MarkdownField } from "@/components/editor/hooks/useMarkdownField";
import { COMMANDS, findCommands, type EditorCommand } from "@/components/editor/lib/commands";
import { imageMarkdown, insertBlock, slashQuery } from "@/components/editor/lib/text-edit";
import { MediaPicker } from "@/components/editor/MediaPicker";
import { cursorPosition, SLASH_MENU_ID, SlashMenu, slashOptionId } from "@/components/editor/SlashMenu";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { countWords } from "@/lib/markdown/words";
import { cn } from "@/lib/utils";

type ContentFieldProps = {
  /** The language of the text. */
  readonly lang?: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly field: MarkdownField;
};

type SlashState = {
  readonly from: number;
  readonly query: string;
  readonly activeIndex: number;
  readonly position: { readonly top: number; readonly left: number };
};

const WORDS_PER_MINUTE = 200;
const tabClass = "rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground transition aria-selected:bg-background aria-selected:text-foreground aria-selected:shadow-sm";

const imageFiles = (data: DataTransfer | null) =>
  [...(data?.files ?? [])].filter((file) => file.type.startsWith("image/"));

/** The Markdown field with its toolbar, slash commands, image upload and preview. */
export function ContentField({ lang, value, onChange, field }: ContentFieldProps) {
  const { ref, trackSelection, edit } = field;
  const preview = useEditorPreview();
  const { isUploading, error: uploadError, upload } = useImageUpload();
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [isDropTarget, setIsDropTarget] = useState(false);
  const [slash, setSlash] = useState<SlashState | null>(null);

  const matches = slash ? findCommands(slash.query) : [];
  const isMenuOpen = matches.length > 0;
  const activeCommand = isMenuOpen ? matches[Math.min(slash!.activeIndex, matches.length - 1)] : null;
  const isPreview = preview.html !== null || preview.isLoading || preview.error !== null;
  const words = countWords(value);

  function runCommand(command: EditorCommand) {
    if ("opens" in command) {
      setIsPickerOpen(true);
    } else {
      edit(command.run);
    }
  }

  function selectFromMenu(command: EditorCommand) {
    const from = slash!.from;
    setSlash(null);
    edit((state) => ({ from, to: state.start, text: "", start: from, end: from }));
    runCommand(command);
  }

  function updateSlashMenu(target: HTMLTextAreaElement) {
    const found = slashQuery({ value: target.value, start: target.selectionStart, end: target.selectionEnd });
    setSlash(found && { ...found, activeIndex: 0, position: cursorPosition(target) });
  }

  function handleChange(event: ChangeEvent<HTMLTextAreaElement>) {
    onChange(event.target.value);
    trackSelection();
    updateSlashMenu(event.target);
  }

  function handleMenuKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) {
      event.preventDefault();
      const count = matches.length;
      setSlash((current) => current && { ...current, activeIndex: (current.activeIndex + step + count) % count });
    } else if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      selectFromMenu(activeCommand!);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setSlash(null);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (isMenuOpen) {
      handleMenuKey(event);
      return;
    }
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
      const command = COMMANDS.find(({ shortcut }) => shortcut === event.key.toLowerCase());
      if (command) {
        event.preventDefault();
        event.stopPropagation();
        runCommand(command);
      }
    }
  }

  const insertImage = (image: UploadedImage) => edit((state) => insertBlock(state, imageMarkdown(image.url, image.alt)));

  async function uploadAll(files: readonly File[]) {
    for (const file of files) {
      const image = await upload(file);
      if (!image) {
        return;
      }
      insertImage(image);
    }
  }

  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const files = imageFiles(event.clipboardData);
    if (files.length > 0) {
      event.preventDefault();
      void uploadAll(files);
    }
  }

  function handleDrop(event: DragEvent<HTMLTextAreaElement>) {
    setIsDropTarget(false);
    const files = imageFiles(event.dataTransfer);
    if (files.length > 0) {
      event.preventDefault();
      void uploadAll(files);
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor="content">Content</Label>
        <div role="tablist" aria-label="Editor view" className="flex rounded-lg bg-muted p-0.5">
          <button type="button" role="tab" aria-selected={!isPreview} className={tabClass} onClick={preview.close}>
            Write
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isPreview}
            className={tabClass}
            onClick={() => void preview.open(value)}
          >
            Preview
          </button>
        </div>
      </div>

      {isPreview ? (
        <div aria-busy={preview.isLoading} className="min-h-[420px] rounded-lg border border-border bg-background p-6">
          {preview.isLoading ? <p className="text-sm text-muted-foreground">Rendering…</p> : null}
          {preview.error ? (
            <p role="alert" className="whitespace-pre-wrap text-sm text-destructive">
              {preview.error}
            </p>
          ) : null}
          {preview.html !== null ? (
            <div lang={lang} className="prose prose-neutral max-w-none break-words dark:prose-invert prose-img:w-full prose-img:rounded-xl" dangerouslySetInnerHTML={{ __html: preview.html }} />
          ) : null}
        </div>
      ) : (
        <div className="rounded-lg border border-input bg-background/70 shadow-sm has-[textarea:focus-visible]:border-primary has-[textarea:focus-visible]:ring-2 has-[textarea:focus-visible]:ring-primary/60">
          <div role="group" aria-label="Formatting" className="flex gap-0.5 overflow-x-auto border-b border-border p-1">
            {COMMANDS.filter(({ symbol }) => symbol).map((command) => (
              <button
                key={command.id}
                type="button"
                // Voice control finds a button by what is written on it, so "H2" stays the name and the
                // title explains it. A name may only add to the text, like "Bold" does to "B".
                aria-label={/[a-z0-9]/i.test(command.symbol ?? "") && !command.label.startsWith(command.symbol ?? "") ? undefined : command.label}
                title={command.shortcut ? `${command.label} (Ctrl+${command.shortcut.toUpperCase()})` : command.label}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => runCommand(command)}
                className={cn(
                  "h-8 shrink-0 rounded-md px-2.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
                  command.id === "bold" && "font-bold",
                  command.id === "italic" && "italic",
                  command.id === "code" && "font-mono",
                )}
              >
                {command.symbol}
              </button>
            ))}
          </div>
          <div className="relative">
            <Textarea
              id="content"
              lang={lang}
              name="content"
              ref={ref}
              value={value}
              aria-describedby="content-hint"
              aria-autocomplete="list"
              aria-controls={isMenuOpen ? SLASH_MENU_ID : undefined}
              aria-activedescendant={activeCommand ? slashOptionId(activeCommand) : undefined}
              className={cn(
                "min-h-[420px] resize-y rounded-none border-0 font-mono leading-6 shadow-none outline-none! focus-visible:ring-0",
                isDropTarget && "bg-primary/5 outline-2 -outline-offset-2 outline-dashed outline-primary",
              )}
              onChange={handleChange}
              onKeyDown={handleKeyDown}
              onSelect={trackSelection}
              onBlur={() => setSlash(null)}
              onPaste={handlePaste}
              onDragOver={(event) => {
                if ([...event.dataTransfer.types].includes("Files")) {
                  event.preventDefault();
                  setIsDropTarget(true);
                }
              }}
              onDragLeave={() => setIsDropTarget(false)}
              onDrop={handleDrop}
            />
            {isMenuOpen ? (
              <SlashMenu
                commands={matches}
                activeIndex={matches.indexOf(activeCommand!)}
                position={slash!.position}
                onSelect={selectFromMenu}
              />
            ) : null}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <p id="content-hint">Markdown and MDX. Type / at the start of a line for commands, or drop an image here.</p>
        <p data-testid="word-count">
          {words} {words === 1 ? "word" : "words"} · {Math.max(1, Math.ceil(words / WORDS_PER_MINUTE))} min read
        </p>
      </div>
      <p role="status" className="sr-only">
        {isMenuOpen ? `${matches.length} commands` : ""}
      </p>
      <p role="status" className="text-xs text-muted-foreground">
        {isUploading ? "Uploading image…" : ""}
      </p>
      {uploadError ? (
        <p role="alert" className="text-xs text-destructive">
          {uploadError}
        </p>
      ) : null}

      {isPickerOpen ? (
        <MediaPicker
          purpose="content"
          onClose={() => setIsPickerOpen(false)}
          onPick={(image) => {
            // Closed first. While the dialog is open, the field behind it gets the focus, but no letters.
            // Closing gives the focus back to it, but Chromium forgets where the cursor was.
            const [start, end] = [ref.current?.selectionStart ?? 0, ref.current?.selectionEnd ?? 0];
            flushSync(() => setIsPickerOpen(false));
            ref.current?.setSelectionRange(start, end);
            insertImage(image);
          }}
        />
      ) : null}
    </div>
  );
}
