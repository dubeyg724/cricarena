import { UserPlus } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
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
      <AppShell
        isConnected={false}
        pageTitle="Player Self-Registration"
        pageSubtitle="Workflow A: Create your central player profile and apply to open tournaments"
      >
        <SetupBanner isConnected={false} />
        <EmptyState
          icon={UserPlus}
          title="Connect Supabase to enable player self-registration"
          description="Self-registered players enter Pending status and require tournament-specific admin approval before entering any auction pool."
          actionLabel="Back to Dashboard"
          actionHref="/"
        />
      </AppShell>
    );
  }

  const currentUser = await requireAuthenticatedUser("/register");
  const [linked, openTournaments] = await Promise.all([
    getPlayerByUserId(currentUser.id),
    listOpenTournaments(),
  ]);

  return (
    <AppShell
      isConnected={true}
      currentUser={currentUser}
      pageTitle="Player Self-Registration"
      pageSubtitle="Create your reusable player profile once and submit tournament registrations for approval"
    >
      <SelfRegisterFlow
        userEmail={currentUser.email ?? ""}
        userFullName={currentUser.fullName}
        existingPlayer={linked?.player ?? null}
        existingProfile={linked?.profile ?? null}
        openTournaments={openTournaments}
      />
    </AppShell>
  );
}
