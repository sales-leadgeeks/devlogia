import { Button } from "@/components/ui/button";
import { LocalTime } from "@/components/ui/local-time";

type RestoreNoticeProps = { readonly savedAt: string; readonly onRestore: () => void; readonly onDiscard: () => void };

/** Offers what this browser kept. It stays until somebody decides. */
export function RestoreNotice({ savedAt, onRestore, onDiscard }: RestoreNoticeProps) {
  return (
    <div className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm">
      <p className="font-medium">Unsaved changes from an earlier visit or another tab</p>
      <p className="mt-1 text-xs text-muted-foreground">
        This browser kept them <LocalTime value={savedAt} />. They were never saved.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={onRestore}>
          Restore changes
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onDiscard}>
          Discard
        </Button>
      </div>
    </div>
  );
}
