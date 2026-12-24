"use server";

import { revalidatePath } from "next/cache";
import {
  addPoolPlayerSchema,
  addSquadMemberSchema,
  assignLeadershipSchema,
  createTeamSchema,
  registerTeamForTournamentSchema,
  updatePoolLotSchema,
  updateTeamSchema,
  upsertAuctionConfigSchema,
} from "@/domain/schemas/phase3";
import {
  addSquadMember,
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

export async function upsertAuctionConfigAction(input: unknown): Promise<ActionResult> {
  const parsed = upsertAuctionConfigSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid auction configuration." };
  try {
    await upsertAuctionConfiguration(parsed.data);
    revalidatePath("/auctions");
    return { success: true };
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
