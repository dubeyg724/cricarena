import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { MatchScorerAndScorecard } from "@/components/matches/match-scorer-and-scorecard";
import { getCurrentUserContext } from "@/lib/auth/session";
import { getMatchFullScorecard } from "@/domain/repositories/scoring.repository";

export const dynamic = "force-dynamic";

export default async function MatchDetailPage({
  params,
}: {
  params: Promise<{ matchId: string }>;
}) {
  const { matchId } = await params;
  const [data, currentUser] = await Promise.all([
    getMatchFullScorecard(matchId),
    getCurrentUserContext(),
  ]);

  if (!data) notFound();

  const canScore =
    Boolean(currentUser?.isSuperAdmin) ||
    Boolean(
      currentUser?.tournamentRoles.some(
        (tr) =>
          tr.tournamentId === data.match.tournamentId &&
          (tr.role === "tournament_admin" || tr.role === "scorer")
      )
    );

  return (
    <div className="space-y-2.5 sm:space-y-3">
      <div className="mx-auto flex max-w-4xl items-center justify-between gap-2">
        <Link
          href={`/matches?tournament=${data.match.tournamentId}`}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-white hover:text-emerald-700"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Matches</span>
        </Link>
        <p className="truncate text-xs font-semibold text-slate-500">
          Match #{data.match.matchNumber} · {data.match.homeTeamCode} vs {data.match.awayTeamCode}
        </p>
      </div>

      <MatchScorerAndScorecard data={data} canScore={canScore} />
    </div>
  );
}
