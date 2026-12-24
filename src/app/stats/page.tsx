import { AppShell } from "@/components/layout/app-shell";
import { SetupBanner } from "@/components/layout/setup-banner";
import { StatsWorkspace } from "@/components/stats/stats-workspace";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getCurrentUserContext } from "@/lib/auth/session";
import { listTournaments } from "@/domain/repositories/tournaments.repository";
import { getTournamentAnalytics } from "@/domain/repositories/analytics.repository";

export const dynamic = "force-dynamic";

export default async function StatsPage({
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

  const bundle =
    connected && selectedTournamentId
      ? await getTournamentAnalytics(selectedTournamentId)
      : {
          tournamentStats: [],
          careerStats: [],
          pointsTable: [],
          awards: [],
          matchHistory: [],
          teamExpenditure: [],
          auctionPurchases: [],
        };

  return (
    <AppShell
      isConnected={connected}
      currentUser={currentUser}
      pageTitle="Statistics, Leaderboards & Points Table"
      pageSubtitle="Verified batting, bowling, fielding, career aggregates, awards, and ICC Net Run Rate"
    >
      <SetupBanner isConnected={connected} />
      <StatsWorkspace
        tournaments={tournaments}
        selectedTournamentId={selectedTournamentId}
        bundle={bundle}
      />
    </AppShell>
  );
}
