import { SetupBanner } from "@/components/layout/setup-banner";
import { TournamentsWorkspace } from "@/components/tournaments/tournaments-workspace";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getCurrentUserContext } from "@/lib/auth/session";
import { listSeasons, listTournaments } from "@/domain/repositories/tournaments.repository";

export const dynamic = "force-dynamic";

export default async function TournamentsPage() {
  const connected = isSupabaseConfigured();
  const [currentUser, seasons, tournaments] = await Promise.all([
    getCurrentUserContext(),
    connected ? listSeasons() : Promise.resolve([]),
    connected ? listTournaments() : Promise.resolve([]),
  ]);

  return (
    <>
      <SetupBanner isConnected={connected} />
      <TournamentsWorkspace
        seasons={seasons}
        tournaments={tournaments}
        canCreate={Boolean(currentUser?.isSuperAdmin)}
      />
    </>
  );
}
