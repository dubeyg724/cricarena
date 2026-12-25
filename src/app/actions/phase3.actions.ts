"use server";

import { revalidatePath } from "next/cache";
import {
  addPoolPlayerSchema,
  addSquadMemberSchema,
  adjustTeamPurseSchema,
  assignLeadershipSchema,
  bulkAssignPoolPlayersSchema,
  createTeamSchema,
  registerTeamForTournamentSchema,
  updatePoolLotSchema,
  updateTeamSchema,
  upsertAuctionConfigSchema,
} from "@/domain/schemas/phase3";
import {
  addSquadMember,
  adjustTeamPurse,
  assignTeamLeadership,
  createGlobalTeam,
  deleteGlobalTeam,
  registerTeamForTournament,
  removeSquadMember,
  updateGlobalTeam,
} from "@/domain/repositories/teams.repository";
import {
  addApprovedPlayerToAuction,
  removePendingPoolLot,
  updatePoolLot,
  upsertAuctionConfiguration,
} from "@/domain/repositories/auction-config.repository";
import type { ActionResult, Team } from "@/domain/types/database";
import { getErrorMessage } from "@/lib/utils";

function friendlyPhase3Error(error: unknown): string {
  const msg = getErrorMessage(error);
  if (msg.includes("team_members_tournament_id_player_id_key")) {
    return "A player cannot be assigned to two teams in the same tournament.";
  }
  if (msg.includes("tournament_teams_tournament_id_team_id_key")) {
    return "This team is already registered in the selected tournament.";
  }
  if (msg.includes("auction_players_auction_session_id_player_id_key")) {
    return "This player is already in this auction session's pool.";
  }
  if (msg.includes("auction_bids_auction_player_id_fkey")) {
    return "This lot has existing bid history and cannot be hard-deleted. Apply migration 00017 so it can be withdrawn safely while preserving bid history.";
  }
  if (msg.includes("do not belong to this tournament") || msg.includes("does not belong to tournament")) {
    return "One or more selected teams do not belong to the current tournament. Refresh the page and re-select participating teams.";
  }
  if (msg.includes("server_updated_at") || msg.includes("current_bid_ends_at")) {
    return "Database schema is out of date. Run migration 00016_realtime_auction_60s_timer.sql in Supabase SQL Editor and retry.";
  }
  return msg;
}

export async function createTeamAction(input: unknown): Promise<ActionResult<Team>> {
  const parsed = createTeamSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid team." };
  try {
    const team = await createGlobalTeam(parsed.data);
    revalidatePath("/teams");
    return { success: true, data: team };
  } catch (error) {
    return { success: false, error: friendlyPhase3Error(error) };
  }
}

export async function updateTeamAction(input: unknown): Promise<ActionResult<Team>> {
  const parsed = updateTeamSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid team update." };
  try {
    const { id, ...rest } = parsed.data;
    const team = await updateGlobalTeam(id, rest);
    revalidatePath("/teams");
    return { success: true, data: team };
  } catch (error) {
    return { success: false, error: friendlyPhase3Error(error) };
  }
}

export async function deleteTeamAction(id: string): Promise<ActionResult> {
  try {
    await deleteGlobalTeam(id);
    revalidatePath("/teams");
    return { success: true };
  } catch (error) {
    return { success: false, error: friendlyPhase3Error(error) };
  }
}

export async function registerTeamForTournamentAction(input: unknown): Promise<ActionResult> {
  const parsed = registerTeamForTournamentSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid team registration." };
  try {
    await registerTeamForTournament(parsed.data);
    revalidatePath("/teams");
    revalidatePath("/auctions");
    return { success: true };
  } catch (error) {
    return { success: false, error: friendlyPhase3Error(error) };
  }
}

export async function adjustTeamPurseAction(input: unknown): Promise<ActionResult> {
  const parsed = adjustTeamPurseSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid purse adjustment." };
  try {
    await adjustTeamPurse({
      tournamentTeamId: parsed.data.tournamentTeamId,
      newRemainingPursePaise: parsed.data.newRemainingPursePaise,
      newInitialPursePaise: parsed.data.newInitialPursePaise,
      note: parsed.data.note || undefined,
    });
    revalidatePath("/teams");
    revalidatePath("/auctions");
    return { success: true };
  } catch (error) {
    return { success: false, error: friendlyPhase3Error(error) };
  }
}

export async function addSquadMemberAction(input: unknown): Promise<ActionResult> {
  const parsed = addSquadMemberSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid squad member." };
  try {
    await addSquadMember(parsed.data);
    revalidatePath("/teams");
    return { success: true };
  } catch (error) {
    return { success: false, error: friendlyPhase3Error(error) };
  }
}

export async function removeSquadMemberAction(memberId: string): Promise<ActionResult> {
  try {
    await removeSquadMember(memberId);
    revalidatePath("/teams");
    return { success: true };
  } catch (error) {
    return { success: false, error: friendlyPhase3Error(error) };
  }
}

export async function assignLeadershipAction(input: unknown): Promise<ActionResult> {
  const parsed = assignLeadershipSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid leadership assignment." };
  try {
    await assignTeamLeadership({
      tournamentTeamId: parsed.data.tournamentTeamId,
      captainPlayerId: parsed.data.captainPlayerId ?? null,
      viceCaptainPlayerId: parsed.data.viceCaptainPlayerId ?? null,
    });
    revalidatePath("/teams");
    return { success: true };
  } catch (error) {
    return { success: false, error: friendlyPhase3Error(error) };
  }
}

export async function upsertAuctionConfigAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = upsertAuctionConfigSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid auction configuration." };
  try {
    const saved = await upsertAuctionConfiguration(parsed.data);
    revalidatePath("/auctions");
    return { success: true, data: saved };
  } catch (error) {
    return { success: false, error: friendlyPhase3Error(error) };
  }
}

export async function addPoolPlayerAction(input: unknown): Promise<ActionResult> {
  const parsed = addPoolPlayerSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid pool player." };
  try {
    await addApprovedPlayerToAuction(parsed.data);
    revalidatePath("/auctions");
    return { success: true };
  } catch (error) {
    return { success: false, error: friendlyPhase3Error(error) };
  }
}

export async function updatePoolLotAction(input: unknown): Promise<ActionResult> {
  const parsed = updatePoolLotSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid lot update." };
  try {
    await updatePoolLot(parsed.data);
    revalidatePath("/auctions");
    return { success: true };
  } catch (error) {
    return { success: false, error: friendlyPhase3Error(error) };
  }
}

export async function removePendingPoolLotAction(auctionPlayerId: string): Promise<ActionResult> {
  try {
    await removePendingPoolLot(auctionPlayerId);
    revalidatePath("/auctions");
    return { success: true };
  } catch (error) {
    return { success: false, error: friendlyPhase3Error(error) };
  }
}

export async function bulkAssignPlayersToPoolsAction(
  input: unknown
): Promise<ActionResult<{ added: number; skipped: number }>> {
  const parsed = bulkAssignPoolPlayersSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid pool assignment.",
    };
  }

  let added = 0;
  let skipped = 0;
  let lastError: string | null = null;

  // Insert sequentially so lot_number increments deterministically inside Postgres
  for (const item of parsed.data.items) {
    try {
      await addApprovedPlayerToAuction({
        auctionSessionId: parsed.data.auctionSessionId,
        registrationId: item.registrationId,
        setName: item.setName,
        basePricePaise: item.basePricePaise,
      });
      added += 1;
    } catch (error) {
      const msg = friendlyPhase3Error(error);
      if (msg.toLowerCase().includes("already in this auction")) {
        skipped += 1;
      } else {
        lastError = msg;
      }
    }
  }

  revalidatePath("/auctions");
  revalidatePath(`/auctions/${parsed.data.auctionSessionId}`);

  if (added === 0 && lastError) {
    return { success: false, error: lastError };
  }

  return { success: true, data: { added, skipped } };
}
