import type { Metadata } from "next";

import { StopRepliesButton } from "@/components/blog/stop-replies-button";
import { readSignedValue } from "@/lib/security/signed-link";

export const metadata: Metadata = {
  title: "Stop reply emails",
  robots: { index: false },
  referrer: "no-referrer",
};

type PageProps = { searchParams: Promise<{ token?: string | string[] }> };

export default async function StopRepliesPage({ searchParams }: PageProps) {
  const { token } = await searchParams;
  const email = typeof token === "string" ? readSignedValue("comment-replies", token) : null;

  return (
    <div className="mx-auto max-w-lg space-y-5 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">Reply emails</h1>
      {email && typeof token === "string" ? (
        <StopRepliesButton token={token} email={email} />
      ) : (
        <p>This link is not complete. Open it from the email again, or copy the whole address.</p>
      )}
    </div>
  );
}
