import Link from "next/link";
import { UserCheck, Users } from "lucide-react";
import { SetupBanner } from "@/components/layout/setup-banner";
import { PlayersDirectory } from "@/components/players/players-directory";
import { AccountRequestsConsole } from "@/components/admin/account-requests-console";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getCurrentUserContext } from "@/lib/auth/session";
import { listPlayersPage } from "@/domain/repositories/players.repository";
import {
  getPendingAccountRequestsCount,
  listAccountRequests,
} from "@/domain/repositories/account-requests.repository";
import type { PlayerSpecialization } from "@/domain/types/database";

export const dynamic = "force-dynamic";

const VALID_SPECS = new Set<string>(["batsman", "bowler", "all_rounder", "wicket_keeper"]);

export default async function PlayersPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; q?: string; spec?: string; tab?: string }>;
}) {
  const connected = isSupabaseConfigured();
  const params = await searchParams;
  const page = Math.max(Number.parseInt(params.page ?? "1", 10) || 1, 1);
  const search = (params.q ?? "").trim();
  const specialization =
    params.spec && VALID_SPECS.has(params.spec)
      ? (params.spec as PlayerSpecialization)
      : "all";

  const currentUser = await getCurrentUserContext();
  const isSuperAdmin = Boolean(currentUser?.isSuperAdmin);
  const activeTab = isSuperAdmin && params.tab === "requests" ? "requests" : "players";

  const canCreatePlayer =
    isSuperAdmin ||
    Boolean(currentUser?.tournamentRoles.some((tr) => tr.role === "tournament_admin"));

  const [pendingRequestsCount, playersPage, accountRequests] = await Promise.all([
    connected && isSuperAdmin ? getPendingAccountRequestsCount() : Promise.resolve(0),
    connected && activeTab === "players"
      ? listPlayersPage({ page, pageSize: 25, search, specialization })
      : Promise.resolve({ items: [], totalCount: 0, page: 1, pageSize: 25 }),
    connected && isSuperAdmin && activeTab === "requests"
      ? listAccountRequests()
      : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-5">
      <SetupBanner isConnected={connected} />

      {isSuperAdmin ? (
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          <Link
            href="/players"
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === "players"
                ? "bg-[#0a1628] text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Players
          </Link>
          <Link
            href="/players?tab=requests"
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === "requests"
                ? "bg-[#0a1628] text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <UserCheck className="h-3.5 w-3.5" />
            Approval Requests
            {pendingRequestsCount > 0 ? (
              <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] font-bold text-[#0a1628]">
                {pendingRequestsCount > 99 ? "99+" : pendingRequestsCount}
              </span>
            ) : null}
          </Link>
        </div>
      ) : null}

      {activeTab === "requests" ? (
        <AccountRequestsConsole requests={accountRequests} />
      ) : (
        <PlayersDirectory
          players={playersPage.items}
          totalCount={playersPage.totalCount}
          page={playersPage.page}
          pageSize={playersPage.pageSize}
          initialSearch={search}
          initialSpec={specialization}
          canCreatePlayer={canCreatePlayer}
        />
      )}
    </div>
  );
}
