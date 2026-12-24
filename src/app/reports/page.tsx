import { FileText } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { SetupBanner } from "@/components/layout/setup-banner";
import { EmptyState } from "@/components/ui/empty-state";
import { ReportsWorkspace } from "@/components/reports/reports-workspace";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { requireAuthenticatedUser } from "@/lib/auth/session";
import { listTournaments } from "@/domain/repositories/tournaments.repository";
import { getTournamentAnalytics } from "@/domain/repositories/analytics.repository";

export const dynamic = "force-dynamic";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ tournament?: string }>;
}) {
  const connected = isSupabaseConfigured();
  const params = await searchParams;

  if (!connected) {
    return (
      <AppShell
        isConnected={false}
        pageTitle="Reports & Exports"
        pageSubtitle="Auction expenditure reports, CSV exports, and print-to-PDF analytics"
      >
        <SetupBanner isConnected={false} />
        <EmptyState
          icon={FileText}
          title="Connect Supabase to generate live reports"
          description="Protected report exports (CSV & Print/PDF) pull exact integer-paise purse transactions and verified match statistics directly from PostgreSQL."
          actionLabel="Back to Dashboard"
          actionHref="/"
        />
      </AppShell>
    );
  }

  const currentUser = await requireAuthenticatedUser("/reports");
  const tournaments = await listTournaments();
  const selectedTournamentId =
    params.tournament && tournaments.some((t) => t.id === params.tournament)
      ? params.tournament
      : tournaments[0]?.id ?? "";

  const bundle = selectedTournamentId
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
      isConnected={true}
      currentUser={currentUser}
      pageTitle="Reports & Exports"
      pageSubtitle="Auction expenditure analysis, player purchases, CSV downloads, and print-to-PDF reports"
    >
      <ReportsWorkspace
        tournaments={tournaments}
        selectedTournamentId={selectedTournamentId}
        bundle={bundle}
      />
    </AppShell>
  );
}
