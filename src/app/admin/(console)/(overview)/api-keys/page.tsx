import type { Metadata } from "next";

import { ApiKeyManager } from "@/components/admin/ApiKeyManager";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { can } from "@/lib/rbac";
import { grantableScopes, withoutSecret } from "@/lib/security/api-key-scopes";
import { getAllApiKeysWithStatus } from "@/lib/security/api-keys";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({
  title: "API keys",
  description: "Issue, rotate and revoke API keys.",
});

export default async function ApiKeysPage() {
  const { user } = await requirePageAccess("api_key:view");
  const { keys, managedUnavailable } = await getAllApiKeysWithStatus();

  return (
    <div className="space-y-8">
      {managedUnavailable ? (
        <p role="status" className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-sm">
          The database is not available, so only keys from the environment are listed and none can be issued.
        </p>
      ) : null}
      <ApiKeyManager
        keys={keys.map(withoutSecret)}
        canManage={can(user, "api_key:manage")}
        grantableScopes={grantableScopes(user)}
      />
    </div>
  );
}
