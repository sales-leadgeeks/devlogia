"use client";

import { useState } from "react";

import { DescribePanel } from "@/components/editor/ai/DescribePanel";
import { ImprovePanel } from "@/components/editor/ai/ImprovePanel";
import { NewsPanel } from "@/components/editor/ai/NewsPanel";
import { OutlinePanel } from "@/components/editor/ai/OutlinePanel";
import { WritePanel } from "@/components/editor/ai/WritePanel";
import type { MarkdownField } from "@/components/editor/hooks/useMarkdownField";
import type { EditorPost } from "@/components/editor/types";
import type { AIBudget } from "@/lib/ai/budget";
import type { LifecycleActor } from "@/lib/cms/lifecycle";
import { can } from "@/lib/rbac";

type AiPanelsProps = {
  readonly isEnabled: boolean;
  /** Whether a news service is configured. */
  readonly hasNews: boolean;
  readonly user: LifecycleActor;
  readonly post: EditorPost;
  readonly field: MarkdownField;
  readonly onChange: (fields: Partial<EditorPost>) => void;
};

const number = new Intl.NumberFormat("en");

/** Every AI tool of the editor. A suggestion changes the text only when somebody accepts it. */
export function AiPanels({ isEnabled, hasNews, user, post, field, onChange }: AiPanelsProps) {
  const [budget, setBudget] = useState<AIBudget | null>(null);

  if (!can(user, "ai:use")) {
    return null;
  }
  if (!isEnabled) {
    // Buttons that never work would only be in the way.
    return <p className="text-xs text-muted-foreground">AI help for writing is not set up on this site.</p>;
  }

  return (
    <section aria-labelledby="ai-help" className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
      <h2 id="ai-help" className="text-sm font-semibold">
        AI help
      </h2>
      <p className="text-xs text-muted-foreground">
        Only suggestions: your text changes when you accept one. AI can be wrong, so check facts, links and code. What you send goes to the AI provider of this site.
      </p>
      <WritePanel post={post} field={field} onBudget={setBudget} />
      <ImprovePanel post={post} field={field} onBudget={setBudget} />
      <DescribePanel post={post} onChange={onChange} onBudget={setBudget} />
      <OutlinePanel post={post} field={field} onBudget={setBudget} />
      {hasNews && can(user, "news:research") ? <NewsPanel post={post} field={field} onBudget={setBudget} /> : null}
      {budget ? (
        <p className="border-t border-border pt-3 text-xs text-muted-foreground">
          You have used {number.format(budget.used)}
          {budget.limit === null ? "" : ` of ${number.format(budget.limit)}`} AI tokens this month. 1,000 tokens are about 750 words.
        </p>
      ) : null}
    </section>
  );
}
