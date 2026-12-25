"use server";

import { revalidatePath } from "next/cache";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { assertSuperAdminAction } from "@/lib/auth/session";
import {
  bulkCreatePlayersSchema,
  bulkTournamentRegistrationSchema,
  createPlayerSchema,
  createSeasonSchema,
  createTournamentSchema,
  reviewRegistrationSchema,
  tournamentRegistrationSchema,
  tournamentSettingsSchema,
  updatePlayerSchema,
  updateTournamentSchema,
  withdrawRegistrationSchema,
} from "@/domain/schemas";
import {
  createSeason,
  createTournament,
  deleteTournament,
  updateTournament,
  updateTournamentSettings,
} from "@/domain/repositories/tournaments.repository";
import {
  createCentralPlayer,
  detectDuplicatePlayers,
  registerPlayerForTournament,
  reviewRegistration,
  updateCentralPlayer,
  withdrawOwnRegistration,
} from "@/domain/repositories/players.repository";
import type { ActionResult, Player, Season, Tournament, TournamentRegistration, TournamentSettings } from "@/domain/types/database";
import { normalizeOptionalEmail, normalizePhoneNumber } from "@/lib/phone";
import { getErrorMessage } from "@/lib/utils";

function friendlyDbError(error: unknown): string {
  const msg = getErrorMessage(error);
  if (msg.includes("idx_players_phone_normalized_unique") || msg.includes("players_primary_phone_key")) {
    return "Duplicate record prevented: this phone number is already registered for another player.";
  }
  if (msg.includes("players_primary_email_key")) {
    return "Duplicate record prevented: this email address is already registered for another player.";
  }
  if (msg.includes("audit_logs is immutable")) {
    return "Cannot delete tournament because database migration 00018_fix_tournament_delete.sql has not been applied yet. Run it in Supabase SQL Editor and retry.";
  }
  if (msg.includes("tournament_registrations_tournament_id_player_id_key") || msg.includes("duplicate key value")) {
    return "Duplicate record prevented: this player is already registered for the selected tournament (or email/phone already exists in the central database).";
  }
  return msg;
}

export async function createSeasonAction(input: unknown): Promise<ActionResult<Season>> {
  const parsed = createSeasonSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid season details." };
  }
  try {
    const season = await createSeason(parsed.data);
    revalidatePath("/tournaments");
    return { success: true, data: season };
  } catch (error) {
    return { success: false, error: friendlyDbError(error) };
  }
}

export async function createTournamentActionV2(input: unknown): Promise<ActionResult<Tournament>> {
  const parsed = createTournamentSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid tournament details." };
  }
  try {
    await assertSuperAdminAction();
    const t = await createTournament(parsed.data);
    revalidatePath("/tournaments");
    revalidatePath("/");
    return { success: true, data: t };
  } catch (error) {
    return { success: false, error: friendlyDbError(error) };
  }
}

export async function updateTournamentAction(input: unknown): Promise<ActionResult<Tournament>> {
  const parsed = updateTournamentSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid tournament update." };
  }
  try {
    await assertSuperAdminAction();
    const { id, ...rest } = parsed.data;
    const t = await updateTournament(id, rest);
    revalidatePath(`/tournaments/${id}`);
    revalidatePath("/tournaments");
    revalidatePath("/");
    return { success: true, data: t };
  } catch (error) {
    return { success: false, error: friendlyDbError(error) };
  }
}

export async function deleteTournamentAction(id: string): Promise<ActionResult> {
  try {
    await assertSuperAdminAction();
    await deleteTournament(id);
    revalidatePath("/tournaments");
    revalidatePath("/");
    return { success: true };
  } catch (error) {
    return { success: false, error: friendlyDbError(error) };
  }
}

export async function updateTournamentSettingsAction(
  input: unknown
): Promise<ActionResult<TournamentSettings>> {
  const parsed = tournamentSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid settings." };
  }
  try {
    await assertSuperAdminAction();
    const settings = await updateTournamentSettings(parsed.data);
    revalidatePath(`/tournaments/${parsed.data.tournamentId}`);
    return { success: true, data: settings };
  } catch (error) {
    return { success: false, error: friendlyDbError(error) };
  }
}

export async function checkDuplicatesAction(params: {
  fullName: string;
  email?: string;
  phone?: string;
  dateOfBirth?: string;
}) {
  return detectDuplicatePlayers(params);
}

export async function createPlayerAction(input: unknown): Promise<ActionResult<Player>> {
  const parsed = createPlayerSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid player profile." };
  }
  try {
    let userId: string | null = null;
    if (parsed.data.linkToCurrentUser) {
      const supabase = await createServerSupabaseClient();
      const { data } = (await supabase?.auth.getUser()) ?? { data: { user: null } };
      if (!data.user) {
        return { success: false, error: "Sign in required to link a player profile." };
      }
      userId = data.user.id;
    }

    const player = await createCentralPlayer({
      fullName: parsed.data.fullName,
      primaryEmail: normalizeOptionalEmail(parsed.data.primaryEmail) ?? undefined,
      primaryPhone: normalizePhoneNumber(parsed.data.primaryPhone) ?? undefined,
      dateOfBirth: parsed.data.dateOfBirth || undefined,
      specialization: parsed.data.specialization,
      battingStyle: parsed.data.battingStyle,
      bowlingStyle: parsed.data.bowlingStyle,
      jerseyNumber: parsed.data.jerseyNumber ?? null,
      city: parsed.data.city || undefined,
      state: parsed.data.state || undefined,
      country: parsed.data.country,
      isOverseas: parsed.data.isOverseas,
      avatarUrl: parsed.data.avatarUrl || undefined,
      bio: parsed.data.bio || undefined,
      defaultBasePricePaise: parsed.data.defaultBasePricePaise,
      userId,
    });

    revalidatePath("/players");
    revalidatePath("/register");
    revalidatePath("/");
    return { success: true, data: player };
  } catch (error) {
    return { success: false, error: friendlyDbError(error) };
  }
}

export interface BulkCreatePlayersResult {
  createdCount: number;
  skippedCount: number;
  created: Array<{ fullName: string; playerCode: string }>;
  errors: Array<{ row: number; fullName: string; reason: string }>;
}

export async function bulkCreatePlayersAction(
  input: unknown
): Promise<ActionResult<BulkCreatePlayersResult>> {
  let actorId: string;
  try {
    const actor = await assertSuperAdminAction();
    actorId = actor.id;
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }

  const parsed = bulkCreatePlayersSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid bulk player data.",
    };
  }

  const created: Array<{ fullName: string; playerCode: string }> = [];
  const errors: Array<{ row: number; fullName: string; reason: string }> = [];
  const BATCH_SIZE = 5;

  for (let start = 0; start < parsed.data.rows.length; start += BATCH_SIZE) {
    const batch = parsed.data.rows.slice(start, start + BATCH_SIZE);
    const settled = await Promise.allSettled(
      batch.map((row) =>
        createCentralPlayer({
          fullName: row.fullName,
          primaryPhone: normalizePhoneNumber(row.primaryPhone) ?? undefined,
          primaryEmail: normalizeOptionalEmail(row.primaryEmail) ?? undefined,
          specialization: row.specialization,
          battingStyle: row.battingStyle,
          bowlingStyle: row.bowlingStyle,
          city: row.city || undefined,
          country: "India",
          defaultBasePricePaise: row.defaultBasePricePaise,
          actorUserId: actorId,
        })
      )
    );

    settled.forEach((result, offset) => {
      const row = batch[offset]!;
      const rowNum = start + offset + 1;
      if (result.status === "fulfilled") {
        created.push({ fullName: result.value.full_name, playerCode: result.value.player_code });
      } else {
        errors.push({
          row: rowNum,
          fullName: row.fullName,
          reason: friendlyDbError(result.reason),
        });
      }
    });
  }

  revalidatePath("/players");
  revalidatePath("/dashboard");

  return {
    success: true,
    data: {
      createdCount: created.length,
      skippedCount: errors.length,
      created,
      errors,
    },
  };
}

export async function updatePlayerAction(input: unknown): Promise<ActionResult> {
  const parsed = updatePlayerSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid player update." };
  }
  try {
    await updateCentralPlayer(parsed.data.playerId, {
      fullName: parsed.data.fullName,
      primaryEmail: normalizeOptionalEmail(parsed.data.primaryEmail) ?? undefined,
      primaryPhone: normalizePhoneNumber(parsed.data.primaryPhone) ?? undefined,
      dateOfBirth: parsed.data.dateOfBirth || undefined,
      specialization: parsed.data.specialization,
      battingStyle: parsed.data.battingStyle,
      bowlingStyle: parsed.data.bowlingStyle,
      jerseyNumber: parsed.data.jerseyNumber ?? null,
      city: parsed.data.city || undefined,
      state: parsed.data.state || undefined,
      country: parsed.data.country,
      isOverseas: parsed.data.isOverseas,
      avatarUrl: parsed.data.avatarUrl || undefined,
      bio: parsed.data.bio || undefined,
      defaultBasePricePaise: parsed.data.defaultBasePricePaise,
    });
    revalidatePath(`/players/${parsed.data.playerId}`);
    revalidatePath("/players");
    return { success: true };
  } catch (error) {
    return { success: false, error: friendlyDbError(error) };
  }
}

export async function registerPlayerAction(
  input: unknown
): Promise<ActionResult<TournamentRegistration>> {
  const parsed = tournamentRegistrationSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid registration." };
  }
  try {
    const reg = await registerPlayerForTournament({
      tournamentId: parsed.data.tournamentId,
      playerId: parsed.data.playerId,
      source: parsed.data.source,
      requestedBasePricePaise: parsed.data.requestedBasePricePaise,
      notes: parsed.data.notes || undefined,
    });
    revalidatePath(`/tournaments/${parsed.data.tournamentId}`);
    revalidatePath(`/players/${parsed.data.playerId}`);
    revalidatePath("/register");
    revalidatePath("/tournaments");
    revalidatePath("/");
    return { success: true, data: reg };
  } catch (error) {
    return { success: false, error: friendlyDbError(error) };
  }
}

export async function bulkRegisterPlayersAction(input: unknown): Promise<
  ActionResult<{
    addedCount: number;
    skippedCount: number;
    errors: Array<{ playerId: string; reason: string }>;
  }>
> {
  const parsed = bulkTournamentRegistrationSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid player selection.",
    };
  }

  let addedCount = 0;
  const errors: Array<{ playerId: string; reason: string }> = [];
  const BATCH_SIZE = 5;

  for (let start = 0; start < parsed.data.playerIds.length; start += BATCH_SIZE) {
    const batch = parsed.data.playerIds.slice(start, start + BATCH_SIZE);
    const settled = await Promise.allSettled(
      batch.map((playerId) =>
        registerPlayerForTournament({
          tournamentId: parsed.data.tournamentId,
          playerId,
          source: "admin",
        })
      )
    );

    settled.forEach((result, offset) => {
      if (result.status === "fulfilled") {
        addedCount += 1;
      } else {
        errors.push({
          playerId: batch[offset]!,
          reason: friendlyDbError(result.reason),
        });
      }
    });
  }

  revalidatePath(`/tournaments/${parsed.data.tournamentId}`);
  revalidatePath("/tournaments");
  revalidatePath("/players");
  revalidatePath("/dashboard");

  return {
    success: true,
    data: {
      addedCount,
      skippedCount: errors.length,
      errors,
    },
  };
}

export async function reviewRegistrationActionV2(
  input: unknown
): Promise<ActionResult<TournamentRegistration>> {
  const parsed = reviewRegistrationSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid review input." };
  }
  try {
    const reg = await reviewRegistration({
      registrationId: parsed.data.registrationId,
      status: parsed.data.status,
      approvedBasePricePaise: parsed.data.approvedBasePricePaise,
      rejectionReason: parsed.data.rejectionReason || undefined,
    });
    revalidatePath(`/tournaments/${reg.tournament_id}`);
    revalidatePath(`/players/${reg.player_id}`);
    revalidatePath("/");
    return { success: true, data: reg };
  } catch (error) {
    return { success: false, error: friendlyDbError(error) };
  }
}

export async function withdrawRegistrationAction(
  input: unknown
): Promise<ActionResult<TournamentRegistration>> {
  const parsed = withdrawRegistrationSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid withdrawal request." };
  }
  try {
    const reg = await withdrawOwnRegistration(parsed.data.registrationId, parsed.data.reason || undefined);
    revalidatePath(`/tournaments/${reg.tournament_id}`);
    revalidatePath(`/players/${reg.player_id}`);
    revalidatePath("/register");
    return { success: true, data: reg };
  } catch (error) {
    return { success: false, error: friendlyDbError(error) };
  }
}
