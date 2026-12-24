import { AppShell } from "@/components/layout/app-shell";
import { SetupBanner } from "@/components/layout/setup-banner";
import { PlayersDirectory } from "@/components/players/players-directory";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getCurrentUserContext } from "@/lib/auth/session";
import { listPlayers } from "@/domain/repositories/players.repository";

export const dynamic = "force-dynamic";

export default async function PlayersPage() {
  const connected = isSupabaseConfigured();
  const [currentUser, players] = await Promise.all([
    getCurrentUserContext(),
    connected ? listPlayers(200) : Promise.resolve([]),
  ]);

  const canCreatePlayer =
    Boolean(currentUser?.isSuperAdmin) ||
    Boolean(currentUser?.tournamentRoles.some((tr) => tr.role === "tournament_admin"));

  return (
    <AppShell
      isConnected={connected}
      currentUser={currentUser}
      pageTitle="Central Player Database"
      pageSubtitle="Reusable global player profiles with duplicate detection and tournament participation tracking"
    >
      <SetupBanner isConnected={connected} />
      <PlayersDirectory players={players} canCreatePlayer={canCreatePlayer} />
    </AppShell>
  );
}
