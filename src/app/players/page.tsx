import { AppShell } from "@/components/layout/app-shell";
import { SetupBanner } from "@/components/layout/setup-banner";
import { PlayersDirectory } from "@/components/players/players-directory";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getCurrentUserContext } from "@/lib/auth/session";
import { listPlayersPage } from "@/domain/repositories/players.repository";
import type { PlayerSpecialization } from "@/domain/types/database";

export const dynamic = "force-dynamic";

const VALID_SPECS = new Set<string>(["batsman", "bowler", "all_rounder", "wicket_keeper"]);

export default async function PlayersPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; q?: string; spec?: string }>;
}) {
  const connected = isSupabaseConfigured();
  const params = await searchParams;
  const page = Math.max(Number.parseInt(params.page ?? "1", 10) || 1, 1);
  const search = (params.q ?? "").trim();
  const specialization =
    params.spec && VALID_SPECS.has(params.spec)
      ? (params.spec as PlayerSpecialization)
      : "all";

  const [currentUser, playersPage] = await Promise.all([
    getCurrentUserContext(),
    connected
      ? listPlayersPage({ page, pageSize: 25, search, specialization })
      : Promise.resolve({ items: [], totalCount: 0, page: 1, pageSize: 25 }),
  ]);

  const canCreatePlayer =
    Boolean(currentUser?.isSuperAdmin) ||
    Boolean(currentUser?.tournamentRoles.some((tr) => tr.role === "tournament_admin"));

  return (
    <AppShell
      isConnected={connected}
      currentUser={currentUser}
      pageTitle="Players"
      pageSubtitle="Central player profiles with server-side search, filtering, and pagination"
    >
      <SetupBanner isConnected={connected} />
      <PlayersDirectory
        players={playersPage.items}
        totalCount={playersPage.totalCount}
        page={playersPage.page}
        pageSize={playersPage.pageSize}
        initialSearch={search}
        initialSpec={specialization}
        canCreatePlayer={canCreatePlayer}
      />
    </AppShell>
  );
}
