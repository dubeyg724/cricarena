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
    <>
      <div className="mb-4 flex flex-col gap-1">
        <Link
          href={`/matches?tournament=${data.match.tournamentId}`}
          className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-emerald-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Matches
        </Link>
        <h2 className="text-lg font-bold tracking-tight text-slate-900">
          Match #{data.match.matchNumber}: {data.match.homeTeamCode} vs {data.match.awayTeamCode}
        </h2>
        <p className="text-xs text-slate-500">
          {data.match.venue ?? "Venue TBD"} · Live Scorer &amp; Auto-Generated Scorecard
        </p>
      </div>

      <MatchScorerAndScorecard data={data} canScore={canScore} />
    </>
  );
}
