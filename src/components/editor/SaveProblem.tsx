import Link from "next/link";

import type { SaveState } from "@/components/editor/types";
import { buttonVariants } from "@/components/ui/button";

type SaveProblemProps = { readonly saveState: SaveState; /** Where to come back to. */ readonly path: string };

export const CONFLICT_ID = "editor-conflict";

/**
 * Stays in view while somebody writes further down. The status line at the top says the same and is
 * the one that screen readers announce.
 */
export function SaveProblem({ saveState, path }: SaveProblemProps) {
  if (saveState.status !== "error" && saveState.status !== "conflict") {
    return null;
  }
  const problem = saveState.status === "error" ? saveState : null;
  return (
    <div
      data-save-problem=""
      className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/60 bg-background p-4 text-sm shadow-lg"
    >
      <p>
        <span className="font-medium">Not saved.</span> {problem ? problem.message : "Somebody else changed it. Your version is still here."}
      </p>
      {!problem ? (
        <a href={`#${CONFLICT_ID}`} className={buttonVariants({ size: "sm" })}>
          Look at both versions
        </a>
      ) : null}
      {problem?.isSignedOut ? (
        <Link href={`/admin/login?callbackUrl=${encodeURIComponent(path)}`} className={buttonVariants({ size: "sm" })}>
          Sign in again
        </Link>
      ) : null}
    </div>
  );
}
