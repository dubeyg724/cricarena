import { UserPlus } from "lucide-react";
import { SetupBanner } from "@/components/layout/setup-banner";
import { EmptyState } from "@/components/ui/empty-state";
import { SelfRegisterFlow } from "@/components/players/self-register-flow";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { requireAuthenticatedUser } from "@/lib/auth/session";
import { getPlayerByUserId } from "@/domain/repositories/players.repository";
import { listOpenTournaments } from "@/domain/repositories/tournaments.repository";

export const dynamic = "force-dynamic";

export default async function SelfRegisterPage() {
  const connected = isSupabaseConfigured();

  if (!connected) {
    return (
      <>
        <SetupBanner isConnected={false} />
        <EmptyState
          icon={UserPlus}
          title="Connect Supabase to enable player self-registration"
          description="Self-registered players enter Pending status and require tournament-specific admin approval before entering any auction pool."
          actionLabel="Back to Dashboard"
          actionHref="/dashboard"
        />
      </>
    );
  }

  const currentUser = await requireAuthenticatedUser("/register");
  const [linked, openTournaments] = await Promise.all([
    getPlayerByUserId(currentUser.id),
    listOpenTournaments(),
  ]);

  return (
    <SelfRegisterFlow
      userEmail={currentUser.email ?? ""}
      userFullName={currentUser.fullName}
      existingPlayer={linked?.player ?? null}
      existingProfile={linked?.profile ?? null}
      openTournaments={openTournaments}
    />
  );
}
