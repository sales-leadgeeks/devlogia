"use client";

import { useState } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type TagsFieldProps = {
  readonly value: readonly string[];
  readonly onChange: (tags: string[]) => void;
};

const parse = (text: string) => [...new Set(text.split(",").map((tag) => tag.trim()).filter(Boolean))];

export function TagsField({ value, onChange }: TagsFieldProps) {
  // The text is what was typed. "next," means the same tags as "next", but the comma has to stay.
  const [text, setText] = useState(value.join(", "));
  const shown = parse(text).join() === value.join() ? text : value.join(", ");

  return (
    <div className="space-y-2">
      <Label htmlFor="tags">Tags</Label>
      <Input
        id="tags"
        name="tags"
        placeholder="nextjs, typescript"
        aria-describedby="tags-hint"
        value={shown}
        onChange={(event) => {
          setText(event.target.value);
          onChange(parse(event.target.value));
        }}
      />
      <p id="tags-hint" className="text-xs text-muted-foreground">
        Separate tags with commas. New ones are created when you save.
      </p>
    </div>
  );
}
