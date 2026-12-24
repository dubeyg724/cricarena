import { AppShell } from "@/components/layout/app-shell";
import { SetupBanner } from "@/components/layout/setup-banner";
import { TeamsWorkspace } from "@/components/teams/teams-workspace";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getCurrentUserContext } from "@/lib/auth/session";
import { listTournamentRegistrations, listTournaments } from "@/domain/repositories/tournaments.repository";
import {
  listGlobalTeams,
  listPurseLedger,
  listTournamentTeamSummaries,
} from "@/domain/repositories/teams.repository";

export const dynamic = "force-dynamic";

export default async function TeamsPage({
  searchParams,
}: {
  searchParams: Promise<{ tournament?: string }>;
}) {
  const connected = isSupabaseConfigured();
  const params = await searchParams;
  const [currentUser, tournaments, globalTeams] = await Promise.all([
    getCurrentUserContext(),
    connected ? listTournaments() : Promise.resolve([]),
    connected ? listGlobalTeams() : Promise.resolve([]),
  ]);

  const selectedTournamentId =
    params.tournament && tournaments.some((t) => t.id === params.tournament)
      ? params.tournament
      : tournaments[0]?.id ?? "";

  const [tournamentTeams, approvedRegistrations, purseLedger] =
    connected && selectedTournamentId
      ? await Promise.all([
          listTournamentTeamSummaries(selectedTournamentId),
          listTournamentRegistrations(selectedTournamentId, "approved"),
          listPurseLedger(selectedTournamentId),
        ])
      : [[], [], []];

  const isSuperAdmin = Boolean(currentUser?.isSuperAdmin);
  const isTournamentAdmin =
    isSuperAdmin ||
    Boolean(
      selectedTournamentId &&
        currentUser?.tournamentRoles.some(
          (tr) => tr.tournamentId === selectedTournamentId && tr.role === "tournament_admin"
        )
    );

  return (
    <AppShell
      isConnected={connected}
      currentUser={currentUser}
      pageTitle="Teams, Squads & Purse Summary"
      pageSubtitle="Team CRUD, tournament enrollment, captain/vice-captain assignment, and immutable INR purse ledger"
    >
      <SetupBanner isConnected={connected} />
      <TeamsWorkspace
        tournaments={tournaments}
        selectedTournamentId={selectedTournamentId}
        globalTeams={globalTeams}
        tournamentTeams={tournamentTeams}
        approvedRegistrations={approvedRegistrations}
        purseLedger={purseLedger}
        isSuperAdmin={isSuperAdmin}
        isTournamentAdmin={isTournamentAdmin}
      />
    </AppShell>
  );
}
