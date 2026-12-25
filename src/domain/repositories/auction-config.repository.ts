import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { AuctionSessionStatus, AuctionPlayerStatus } from "@/domain/types/database";

export interface AuctionSessionWithConfig {
  id: string;
  tournamentId: string;
  tournamentName: string;
  name: string;
  description: string | null;
  status: AuctionSessionStatus;
  scheduledStartAt: string | null;
  initialPursePaise: number;
  fixedBidIncrementPaise: number;
  minSquadSize: number;
  maxSquadSize: number;
  timerSeconds: number;
  antiSnipeExtendSeconds: number;
  participatingTeamIds: string[];
  poolCount: number;
}

export interface AuctionPoolPlayerRow {
  id: string;
  auctionSessionId: string;
  tournamentId: string;
  playerId: string;
  registrationId: string;
  lotNumber: number;
  setName: string;
  basePricePaise: number;
  status: AuctionPlayerStatus;
  playerCode: string;
  fullName: string;
  avatarUrl: string | null;
  specialization: string;
  battingStyle: string;
  bowlingStyle: string;
  city: string | null;
}

export interface EligibleApprovedPlayerRow {
  registrationId: string;
  playerId: string;
  playerCode: string;
  fullName: string;
  avatarUrl: string | null;
  specialization: string;
  battingStyle: string;
  bowlingStyle: string;
  approvedBasePricePaise: number;
}

export async function listAuctionSessionsWithConfig(
  tournamentId?: string
): Promise<AuctionSessionWithConfig[]> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return [];

  let query = supabase
    .from("auction_sessions")
    .select(
      "id, tournament_id, name, description, status, scheduled_start_at, tournaments(name), auction_settings(initial_purse_paise, fixed_bid_increment_paise, min_squad_size, max_squad_size, timer_seconds, anti_snipe_extend_seconds, participating_team_ids)"
    )
    .order("created_at", { ascending: false });

  if (tournamentId) {
    query = query.eq("tournament_id", tournamentId);
  }

  const sessRes = await query;
  if (sessRes.error || !sessRes.data || sessRes.data.length === 0) return [];

  const sessionIds = (sessRes.data as Array<{ id: string }>).map((s) => s.id);
  const poolQuery = supabase
    .from("auction_players")
    .select("auction_session_id");
  const poolRes = tournamentId
    ? await poolQuery.eq("tournament_id", tournamentId)
    : await poolQuery.in("auction_session_id", sessionIds);

  const counts = new Map<string, number>();
  for (const r of (poolRes.data ?? []) as Array<{ auction_session_id: string }>) {
    counts.set(r.auction_session_id, (counts.get(r.auction_session_id) ?? 0) + 1);
  }

  return (
    (sessRes.data ?? []) as Array<{
      id: string;
      tournament_id: string;
      name: string;
      description: string | null;
      status: AuctionSessionStatus;
      scheduled_start_at: string | null;
      tournaments?: { name?: string } | null;
      auction_settings?: {
        initial_purse_paise?: number;
        fixed_bid_increment_paise?: number;
        min_squad_size?: number;
        max_squad_size?: number;
        timer_seconds?: number;
        anti_snipe_extend_seconds?: number;
        participating_team_ids?: string[];
      } | null;
    }>
  ).map((s) => ({
    id: s.id,
    tournamentId: s.tournament_id,
    tournamentName: s.tournaments?.name ?? "Tournament",
    name: s.name,
    description: s.description,
    status: s.status,
    scheduledStartAt: s.scheduled_start_at,
    initialPursePaise: Number(s.auction_settings?.initial_purse_paise ?? 0),
    fixedBidIncrementPaise: Number(s.auction_settings?.fixed_bid_increment_paise ?? 2500000),
    minSquadSize: s.auction_settings?.min_squad_size ?? 11,
    maxSquadSize: s.auction_settings?.max_squad_size ?? 18,
    timerSeconds: s.auction_settings?.timer_seconds ?? 60,
    antiSnipeExtendSeconds: s.auction_settings?.anti_snipe_extend_seconds ?? 60,
    participatingTeamIds: s.auction_settings?.participating_team_ids ?? [],
    poolCount: counts.get(s.id) ?? 0,
  }));
}

export async function getAuctionPoolAndEligible(
  sessionId: string,
  tournamentId: string
): Promise<{
  pool: AuctionPoolPlayerRow[];
  eligible: EligibleApprovedPlayerRow[];
}> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return { pool: [], eligible: [] };

  const [poolRes, regRes] = await Promise.all([
    supabase
      .from("auction_players")
      .select(
        "id, auction_session_id, tournament_id, player_id, registration_id, lot_number, set_name, base_price_paise, status, players(id, player_code, full_name)"
      )
      .eq("auction_session_id", sessionId)
      .order("lot_number", { ascending: true }),
    supabase
      .from("tournament_registrations")
      .select(
        "id, player_id, requested_base_price_paise, approved_base_price_paise, players(id, player_code, full_name)"
      )
      .eq("tournament_id", tournamentId)
      .eq("status", "approved"),
  ]);

  const relevantPlayerIds = Array.from(
    new Set([
      ...((poolRes.data ?? []) as Array<{ player_id: string }>).map((p) => p.player_id),
      ...((regRes.data ?? []) as Array<{ player_id: string }>).map((r) => r.player_id),
    ])
  );

  const profilesRes =
    relevantPlayerIds.length > 0
      ? await supabase
          .from("player_profiles")
          .select("player_id, avatar_url, specialization, batting_style, bowling_style, city")
          .in("player_id", relevantPlayerIds)
      : { data: [] };

  const profMap = new Map<
    string,
    {
      avatar_url: string | null;
      specialization: string;
      batting_style: string;
      bowling_style: string;
      city: string | null;
    }
  >();
  for (const p of (profilesRes.data ?? []) as Array<{
    player_id: string;
    avatar_url: string | null;
    specialization: string;
    batting_style: string;
    bowling_style: string;
    city: string | null;
  }>) {
    profMap.set(p.player_id, p);
  }

  const poolRows: AuctionPoolPlayerRow[] = (
    (poolRes.data ?? []) as Array<{
      id: string;
      auction_session_id: string;
      tournament_id: string;
      player_id: string;
      registration_id: string;
      lot_number: number;
      set_name: string;
      base_price_paise: number;
      status: AuctionPlayerStatus;
      players?: { player_code?: string; full_name?: string } | null;
    }>
  ).map((lot) => {
    const prof = profMap.get(lot.player_id);
    return {
      id: lot.id,
      auctionSessionId: lot.auction_session_id,
      tournamentId: lot.tournament_id,
      playerId: lot.player_id,
      registrationId: lot.registration_id,
      lotNumber: lot.lot_number,
      setName: lot.set_name,
      basePricePaise: Number(lot.base_price_paise),
      status: lot.status,
      playerCode: lot.players?.player_code ?? "",
      fullName: lot.players?.full_name ?? "Player",
      avatarUrl: prof?.avatar_url ?? null,
      specialization: prof?.specialization ?? "all_rounder",
      battingStyle: prof?.batting_style ?? "right_hand_bat",
      bowlingStyle: prof?.bowling_style ?? "none",
      city: prof?.city ?? null,
    };
  });

  const alreadyInPool = new Set(poolRows.map((r) => r.playerId));

  const eligible: EligibleApprovedPlayerRow[] = (
    (regRes.data ?? []) as Array<{
      id: string;
      player_id: string;
      requested_base_price_paise: number;
      approved_base_price_paise: number | null;
      players?: { player_code?: string; full_name?: string } | null;
    }>
  )
    .filter((r) => !alreadyInPool.has(r.player_id))
    .map((r) => {
      const prof = profMap.get(r.player_id);
      return {
        registrationId: r.id,
        playerId: r.player_id,
        playerCode: r.players?.player_code ?? "",
        fullName: r.players?.full_name ?? "Player",
        avatarUrl: prof?.avatar_url ?? null,
        specialization: prof?.specialization ?? "all_rounder",
        battingStyle: prof?.batting_style ?? "right_hand_bat",
        bowlingStyle: prof?.bowling_style ?? "none",
        approvedBasePricePaise: Number(r.approved_base_price_paise ?? r.requested_base_price_paise ?? 0),
      };
    });

  return { pool: poolRows, eligible };
}

export async function upsertAuctionConfiguration(input: {
  auctionSessionId?: string | null;
  tournamentId: string;
  name: string;
  description?: string;
  scheduledStartAt?: string;
  initialPursePaise: number;
  fixedBidIncrementPaise: number;
  minSquadSize: number;
  maxSquadSize: number;
  timerSeconds: number;
  antiSnipeExtendSeconds: number;
  participatingTeamIds: string[];
}): Promise<{ id: string }> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  let scheduledIso: string | null = null;
  if (input.scheduledStartAt) {
    const parsedDate = new Date(input.scheduledStartAt);
    if (Number.isNaN(parsedDate.getTime())) {
      throw new Error("Enter a valid scheduled start date and time.");
    }
    scheduledIso = parsedDate.toISOString();
  }

  const { data, error } = await supabase.rpc("upsert_auction_configuration", {
    p_auction_session_id: input.auctionSessionId ?? null,
    p_tournament_id: input.tournamentId,
    p_name: input.name,
    p_description: input.description || null,
    p_scheduled_start_at: scheduledIso,
    p_initial_purse_paise: input.initialPursePaise,
    p_fixed_bid_increment_paise: input.fixedBidIncrementPaise,
    p_min_squad_size: input.minSquadSize,
    p_max_squad_size: input.maxSquadSize,
    p_timer_seconds: input.timerSeconds,
    p_anti_snipe_extend_seconds: input.antiSnipeExtendSeconds,
    p_participating_team_ids: input.participatingTeamIds,
  });

  if (error) throw new Error(error.message);
  const row = data as { id?: string } | null;
  if (!row?.id) throw new Error("Auction session was saved but no session ID was returned.");
  return { id: row.id };
}

export async function addApprovedPlayerToAuction(input: {
  auctionSessionId: string;
  registrationId: string;
  basePricePaise?: number;
  setName: string;
}) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase.rpc("add_approved_player_to_auction", {
    p_auction_session_id: input.auctionSessionId,
    p_registration_id: input.registrationId,
    p_base_price_paise: input.basePricePaise ?? null,
    p_set_name: input.setName,
  });

  if (error) throw new Error(error.message);
  return data;
}

export async function updatePoolLot(input: {
  auctionPlayerId: string;
  basePricePaise: number;
  setName: string;
}) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { error } = await supabase
    .from("auction_players")
    .update({
      base_price_paise: input.basePricePaise,
      set_name: input.setName,
    })
    .eq("id", input.auctionPlayerId)
    .eq("status", "pending");

  if (error) throw new Error(error.message);
}

export async function removePendingPoolLot(auctionPlayerId: string) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase.rpc("remove_auction_pool_lot", {
    p_auction_player_id: auctionPlayerId,
  });

  if (error) throw new Error(error.message);
  return data;
}
