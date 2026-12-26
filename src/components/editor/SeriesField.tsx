"use client";

import { useState } from "react";

import type { EditorPost } from "@/components/editor/types";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fetchJson } from "@/lib/client/fetch-json";
import { useAsyncData } from "@/lib/hooks/use-async-data";

type SeriesFieldProps = {
  readonly title: string;
  readonly position: string;
  readonly onChange: (changes: Partial<Pick<EditorPost, "series" | "seriesPosition">>) => void;
};

const loadTitles = async (signal: AbortSignal) =>
  (await fetchJson<{ series: ReadonlyArray<{ id: string; title: string }> }>("/api/admin/series", { signal })).series;

export function SeriesField({ title, position, onChange }: SeriesFieldProps) {
  const [isUsed, setIsUsed] = useState(false);
  const { data: existing } = useAsyncData(isUsed ? loadTitles : null);

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-2">
        <div className="space-y-2">
          <Label htmlFor="series">Series</Label>
          <Input
            id="series"
            list="series-titles"
            maxLength={180}
            placeholder="None"
            autoComplete="off"
            aria-describedby="series-hint"
            value={title}
            onFocus={() => setIsUsed(true)}
            onChange={(event) => onChange({ series: event.target.value })}
          />
          <datalist id="series-titles">
            {existing?.map((entry) => (
              <option key={entry.id} value={entry.title} />
            ))}
          </datalist>
        </div>
        <div className="space-y-2">
          <Label htmlFor="series-position">Part</Label>
          <Input
            id="series-position"
            inputMode="numeric"
            maxLength={3}
            disabled={!title.trim()}
            value={position}
            onChange={(event) => onChange({ seriesPosition: event.target.value.replace(/\D/g, "").replace(/^0+/, "") })}
          />
        </div>
      </div>
      <p id="series-hint" className="text-xs text-muted-foreground">
        For posts that build on each other. A new title starts a new series.
      </p>
    </div>
  );
}
