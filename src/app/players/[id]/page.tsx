import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { PlayerProfileView } from "@/components/players/player-profile-view";
import { getCurrentUserContext } from "@/lib/auth/session";
import { getPlayerFullDetails } from "@/domain/repositories/players.repository";

export const dynamic = "force-dynamic";

export default async function PlayerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [details, currentUser] = await Promise.all([
    getPlayerFullDetails(id),
    getCurrentUserContext(),
  ]);

  if (!details) notFound();

  const canEdit =
    Boolean(currentUser?.isSuperAdmin) ||
    Boolean(currentUser && details.player.user_id === currentUser.id);

  return (
    <AppShell
      isConnected={true}
      currentUser={currentUser}
      pageTitle={details.player.full_name}
      pageSubtitle={`Central Player Profile · ${details.player.player_code}`}
    >
      <Link
        href="/players"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-emerald-700"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Players
      </Link>

      <PlayerProfileView
        player={details.player}
        profile={details.profile}
        participations={details.participations}
        careerStats={details.careerStats}
        canEdit={canEdit}
      />
    </AppShell>
  );
}
