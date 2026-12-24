import { SetupBanner } from "@/components/layout/setup-banner";
import { StatsWorkspace } from "@/components/stats/stats-workspace";
import { isSupabaseConfigured } from "@/lib/supabase/config";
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

  const tournaments = connected ? await listTournaments() : [];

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
    <>
      <SetupBanner isConnected={connected} />
      <StatsWorkspace
        tournaments={tournaments}
        selectedTournamentId={selectedTournamentId}
        bundle={bundle}
      />
    </>
  );
}
