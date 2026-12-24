import { AppShell } from "@/components/layout/app-shell";
import { SetupBanner } from "@/components/layout/setup-banner";
import { AuctionConfigWorkspace } from "@/components/auctions/auction-config-workspace";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getCurrentUserContext } from "@/lib/auth/session";
import { listTournaments } from "@/domain/repositories/tournaments.repository";
import { listTournamentTeamSummaries } from "@/domain/repositories/teams.repository";
import {
  getAuctionPoolAndEligible,
  listAuctionSessionsWithConfig,
} from "@/domain/repositories/auction-config.repository";

export const dynamic = "force-dynamic";

export default async function AuctionsPage({
  searchParams,
}: {
  searchParams: Promise<{ tournament?: string; session?: string }>;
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

  const [sessions, teams] =
    connected && selectedTournamentId
      ? await Promise.all([
          listAuctionSessionsWithConfig(selectedTournamentId),
          listTournamentTeamSummaries(selectedTournamentId),
        ])
      : [[], []];

  const selectedSessionId =
    params.session && sessions.some((s) => s.id === params.session)
      ? params.session
      : sessions[0]?.id ?? "";

  const { pool, eligible } =
    connected && selectedSessionId && selectedTournamentId
      ? await getAuctionPoolAndEligible(selectedSessionId, selectedTournamentId)
      : { pool: [], eligible: [] };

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
      pageTitle="Auction Configuration & Player Pool"
      pageSubtitle="Independent tournament auction sessions, INR purse/increment rules, and approved player pools (live bidding in Phase 4)"
    >
      <SetupBanner isConnected={connected} />
      <AuctionConfigWorkspace
        tournaments={tournaments}
        selectedTournamentId={selectedTournamentId}
        sessions={sessions}
        selectedSessionId={selectedSessionId}
        teams={teams}
        pool={pool}
        eligible={eligible}
        isTournamentAdmin={isTournamentAdmin}
      />
    </AppShell>
  );
}
