import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { LiveAuctionRoom } from "@/components/auctions/live-auction-room";
import { getCurrentUserContext } from "@/lib/auth/session";
import { getLiveAuctionState } from "@/domain/repositories/live-auction.repository";

export const dynamic = "force-dynamic";

export default async function LiveAuctionRoomPage({
  params,
  searchParams,
}: {
  params: Promise<{ sessionId: string }>;
  searchParams: Promise<{ pool?: string }>;
}) {
  const [{ sessionId }, sp] = await Promise.all([params, searchParams]);
  const [state, currentUser] = await Promise.all([
    getLiveAuctionState(sessionId),
    getCurrentUserContext(),
  ]);

  if (!state) notFound();

  const isAdmin =
    Boolean(currentUser?.isSuperAdmin) ||
    Boolean(
      currentUser?.tournamentRoles.some(
        (tr) => tr.tournamentId === state.session.tournamentId && tr.role === "tournament_admin"
      )
    );

  return (
    <>
      <div className="mb-4 flex flex-col gap-1">
        <Link
          href={`/auctions?tournament=${state.session.tournamentId}&session=${sessionId}`}
          className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-emerald-700"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Auction Configuration
        </Link>
        <h2 className="text-lg font-bold tracking-tight text-slate-900">{state.session.name}</h2>
        <p className="text-xs text-slate-500">
          {state.session.tournamentName} · Real-Time Live Auction Room
        </p>
      </div>

      <LiveAuctionRoom
        state={state}
        currentUserId={currentUser?.id ?? null}
        isAdmin={isAdmin}
        initialPool={sp.pool ?? null}
      />
    </>
  );
}
