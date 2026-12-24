import { AppShell } from "@/components/layout/app-shell";
import { SetupBanner } from "@/components/layout/setup-banner";
import { MatchesWorkspace } from "@/components/matches/matches-workspace";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getCurrentUserContext } from "@/lib/auth/session";
import { listTournaments } from "@/domain/repositories/tournaments.repository";
import { listTournamentTeamSummaries } from "@/domain/repositories/teams.repository";
import { listTournamentMatches } from "@/domain/repositories/scoring.repository";

export const dynamic = "force-dynamic";

export default async function MatchesPage({
  searchParams,
}: {
  searchParams: Promise<{ tournament?: string }>;
}) {
  const connected = isSupabaseConfigured();
  const params = await searchParams;
  const [currentUser, tournaments] = await Promise.all([
    getCurrentUserContext(),
    connected ? listTournaments() : Promise.resolve([]),
  ]);

  const selectedTournamentId =
    params.tournament && tournaments.some((t) => t.id === params.tournament)
      ? params.tournament
      : tournaments[0]?.id ?? "";

  const [teams, matches] =
    connected && selectedTournamentId
      ? await Promise.all([
          listTournamentTeamSummaries(selectedTournamentId),
          listTournamentMatches(selectedTournamentId),
        ])
      : [[], []];

  const isAdmin =
    Boolean(currentUser?.isSuperAdmin) ||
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
      pageTitle="Matches & Ball-by-Ball Scoring"
      pageSubtitle="Fixture scheduling, match officials, toss, tablet-friendly scoring, and auto-generated scorecards"
    >
      <SetupBanner isConnected={connected} />
      <MatchesWorkspace
        tournaments={tournaments}
        selectedTournamentId={selectedTournamentId}
        teams={teams}
        matches={matches}
        isAdmin={isAdmin}
      />
    </AppShell>
  );
}
