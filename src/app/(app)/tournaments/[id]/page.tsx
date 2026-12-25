import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { TournamentDetailConsole } from "@/components/tournaments/tournament-detail-console";
import { getCurrentUserContext } from "@/lib/auth/session";
import {
  getTournamentWithSettings,
  listSeasons,
  listTournamentRegistrations,
} from "@/domain/repositories/tournaments.repository";
import { listPlayers } from "@/domain/repositories/players.repository";

export const dynamic = "force-dynamic";

export default async function TournamentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [data, currentUser, seasons, registrations, allPlayers] = await Promise.all([
    getTournamentWithSettings(id),
    getCurrentUserContext(),
    listSeasons(),
    listTournamentRegistrations(id),
    listPlayers(200, { includeTournamentCount: false }),
  ]);

  if (!data) {
    notFound();
  }

  const isSuperAdmin = Boolean(currentUser?.isSuperAdmin);
  const isTournamentAdmin =
    isSuperAdmin ||
    Boolean(
      currentUser?.tournamentRoles.some(
        (tr) => tr.tournamentId === id && tr.role === "tournament_admin"
      )
    );

  return (
    <>
      <div className="mb-4 flex flex-col gap-1">
        <Link
          href="/tournaments"
          className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-emerald-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Tournaments
        </Link>
        <h2 className="text-lg font-bold tracking-tight text-slate-900">{data.tournament.name}</h2>
        <p className="text-xs text-slate-500">
          {data.tournament.season_label} · {data.tournament.format.toUpperCase()} (
          {data.tournament.overs_per_innings} ov)
        </p>
      </div>

      <TournamentDetailConsole
        tournament={data.tournament}
        settings={data.settings}
        seasons={seasons}
        registrations={registrations}
        allPlayers={allPlayers}
        isTournamentAdmin={isTournamentAdmin}
        isSuperAdmin={isSuperAdmin}
      />
    </>
  );
}
