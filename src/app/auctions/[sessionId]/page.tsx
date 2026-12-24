import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { LiveAuctionRoom } from "@/components/auctions/live-auction-room";
import { getCurrentUserContext } from "@/lib/auth/session";
import { getLiveAuctionState } from "@/domain/repositories/live-auction.repository";

export const dynamic = "force-dynamic";

export default async function LiveAuctionRoomPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await params;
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
    <AppShell
      isConnected={true}
      currentUser={currentUser}
      pageTitle={state.session.name}
      pageSubtitle={`${state.session.tournamentName} · Real-Time Live Auction Room`}
    >
      <Link
        href={`/auctions?tournament=${state.session.tournamentId}&session=${sessionId}`}
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-emerald-700"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Auction Configuration
      </Link>

      <LiveAuctionRoom
        state={state}
        currentUserId={currentUser?.id ?? null}
        isAdmin={isAdmin}
      />
    </AppShell>
  );
}
