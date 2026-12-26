import { requirePageAccess } from "@/lib/auth/page-guard";
import { can } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";
import { grantableScopes } from "@/lib/security/api-key-scopes";
import { getAllApiKeysWithStatus } from "@/lib/security/api-keys";
import { ApiKeyManager } from "@/components/admin/ApiKeyManager";

export const metadata = buildMetadata({
  title: "API Keys & Access Tokens",
  description: "Issue and manage scoped API keys and environment tokens.",
});

export default async function ApiKeysPage() {
  const { user } = await requirePageAccess("api_key:view");

  const { keys, managedUnavailable } = await getAllApiKeysWithStatus();
  const allKeys = keys.map((k) => ({
    ...k,
    key: k.displayKey,
  }));

  return (
    <div className="space-y-6">
      {managedUnavailable && (
        <div
          role="status"
          className="rounded-2xl border border-amber-300/50 bg-amber-100/80 p-4 text-amber-950 shadow-sm"
        >
          <p className="text-sm font-semibold">Managed API keys unavailable</p>
          <p className="mt-1 text-sm text-amber-900/80">
            The database is disabled or the ApiKey migration has not been deployed. Only environment keys are
            listed, and issuing or revoking keys will fail until the migration is applied.
          </p>
        </div>
      )}
      <ApiKeyManager initialKeys={allKeys} canManage={can(user, "api_key:manage")} grantableScopes={grantableScopes(user)} />
    </div>
  );
}
