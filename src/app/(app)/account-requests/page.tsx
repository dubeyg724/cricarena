import { UserCheck } from "lucide-react";
import { SetupBanner } from "@/components/layout/setup-banner";
import { EmptyState } from "@/components/ui/empty-state";
import { AccountRequestsConsole } from "@/components/admin/account-requests-console";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { requireSuperAdminContext } from "@/lib/auth/session";
import { listAccountRequests } from "@/domain/repositories/account-requests.repository";

export const dynamic = "force-dynamic";

export default async function AccountRequestsPage() {
  const connected = isSupabaseConfigured();

  if (!connected) {
    return (
      <>
        <SetupBanner isConnected={false} />
        <EmptyState
          icon={UserCheck}
          title="Connect Supabase to review account requests"
          description="Public player registrations appear here for Global Super Admin approval or rejection."
          actionLabel="Back to Dashboard"
          actionHref="/dashboard"
        />
      </>
    );
  }

  await requireSuperAdminContext();
  const requests = await listAccountRequests();

  return <AccountRequestsConsole requests={requests} />;
}
