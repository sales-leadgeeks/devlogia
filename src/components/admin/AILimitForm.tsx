"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/account/AuthCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { sendJson } from "@/lib/client/fetch-json";
import { useAction } from "@/lib/hooks/use-action";

type AILimitFormProps = {
  readonly userId: string;
  readonly name: string;
  readonly limit: number | null;
  /** What counts without a limit of their own. */
  readonly siteLimit: number | null;
};

/** A limit for one person. An empty field goes back to the limit of the site. */
export function AILimitForm({ userId, name, limit, siteLimit }: AILimitFormProps) {
  const router = useRouter();
  const [value, setValue] = useState(limit === null ? "" : String(limit));
  const { isPending, error, run } = useAction();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await run(() => sendJson("PUT", `/api/admin/ai/limits/${userId}`, { monthlyTokens: value === "" ? null : Number(value) }))) {
      toast.success(value === "" ? `The limit of the site counts for ${name}` : `New limit for ${name}`);
      router.refresh();
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-1">
      <div className="flex items-center gap-2">
        <Input
          aria-label={`Tokens per month for ${name}`}
          type="number"
          min={0}
          max={1_000_000_000}
          className="w-36"
          placeholder={siteLimit === null ? "No limit" : String(siteLimit)}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        <Button type="submit" size="sm" variant="outline" isBusy={isPending} disabled={value === (limit === null ? "" : String(limit))}>
          Save
        </Button>
      </div>
      <FormError>{error}</FormError>
    </form>
  );
}
