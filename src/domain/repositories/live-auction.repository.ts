import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { AuctionPlayerStatus, AuctionSessionStatus, Team } from "@/domain/types/database";

export interface LiveLotDTO {
  id: string;
  lotNumber: number;
  setName: string;
  playerId: string;
  playerCode: string;
  fullName: string;
  avatarUrl: string | null;
  specialization: string;
  battingStyle: string;
  bowlingStyle: string;
  city: string | null;
  basePricePaise: number;
  status: AuctionPlayerStatus;
  currentHighestBidPaise: number | null;
  currentHighestTeamId: string | null;
  currentHighestTeamName: string | null;
  currentHighestTeamCode: string | null;
  bidSequence: number;
  lotEndsAt: string | null;
  pausedRemainingSeconds: number | null;
  reopenedCount: number;
}

export interface LiveBidDTO {
  id: string;
  auctionPlayerId: string;
  tournamentTeamId: string;
  teamName: string;
  teamCode: string;
  bidSequence: number;
  amountPaise: number;
  isOpeningBid: boolean;
  serverReceivedAt: string;
}

export interface LiveTeamPurseDTO {
  id: string;
  teamName: string;
  shortCode: string;
  primaryColor: string;
  captainUserId: string | null;
  initialPursePaise: number;
  spentPursePaise: number;
  remainingPursePaise: number;
  squadCount: number;
  minSquadSize: number;
  maxSquadSize: number;
  requiredReservePaise: number;
  maxSpendablePaise: number;
  purchasedPlayers: Array<{
    playerId: string;
    fullName: string;
    acquiredPricePaise: number;
  }>;
}

export interface LiveEventDTO {
  id: string;
  eventType: string;
  summary: string;
  createdAt: string;
}

export interface LiveAuctionState {
  serverTime: string;
  session: {
    id: string;
    tournamentId: string;
    tournamentName: string;
    name: string;
    status: AuctionSessionStatus;
    currentLotPlayerId: string | null;
    currentBidEndsAt: string | null;
    fixedBidIncrementPaise: number;
    minSquadSize: number;
    maxSquadSize: number;
    timerSeconds: number;
    antiSnipeExtendSeconds: number;
    reserveMinPurseForSquad: boolean;
    participatingTeamIds: string[];
  };
  lots: LiveLotDTO[];
  currentLot: LiveLotDTO | null;
  bidsForCurrentLot: LiveBidDTO[];
  teams: LiveTeamPurseDTO[];
  events: LiveEventDTO[];
}

export async function getLiveAuctionState(sessionId: string): Promise<LiveAuctionState | null> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return null;

  const { data: sessionRow, error: sErr } = await supabase
    .from("auction_sessions")
    .select("*, tournaments(name), auction_settings(*)")
    .eq("id", sessionId)
    .maybeSingle();

  if (sErr || !sessionRow) return null;

  const settings = (sessionRow.auction_settings ?? {}) as {
    fixed_bid_increment_paise?: number;
    min_squad_size?: number;
    max_squad_size?: number;
    timer_seconds?: number;
    anti_snipe_extend_seconds?: number;
    reserve_min_purse_for_squad?: boolean;
    participating_team_ids?: string[];
  };

  const tournamentId = sessionRow.tournament_id as string;

  const [lotsRes, teamsRes, membersRes, eventsRes] = await Promise.all([
    supabase
      .from("auction_players")
      .select(
        "id, lot_number, set_name, player_id, base_price_paise, status, current_highest_bid_paise, current_highest_team_id, bid_sequence, lot_ends_at, paused_remaining_seconds, reopened_count, players(id, player_code, full_name)"
      )
      .eq("auction_session_id", sessionId)
      .order("lot_number", { ascending: true }),
    supabase
      .from("tournament_teams")
      .select(
        "id, captain_user_id, initial_purse_paise, spent_purse_paise, remaining_purse_paise, min_squad_size, max_squad_size, teams(id, name, short_code, primary_color)"
      )
      .eq("tournament_id", tournamentId)
      .order("created_at", { ascending: true }),
    supabase
      .from("team_members")
      .select("tournament_team_id, player_id, acquired_price_paise, acquired_via, players(full_name)")
      .eq("tournament_id", tournamentId)
      .eq("is_active", true),
    supabase
      .from("auction_events")
      .select("id, event_type, summary, created_at")
      .eq("auction_session_id", sessionId)
      .order("created_at", { ascending: false })
      .limit(30),
  ]);

  const lotPlayerIds = Array.from(
    new Set(((lotsRes.data ?? []) as Array<{ player_id: string }>).map((l) => l.player_id))
  );
  const profilesRes =
    lotPlayerIds.length > 0
      ? await supabase
          .from("player_profiles")
          .select("player_id, avatar_url, specialization, batting_style, bowling_style, city")
          .in("player_id", lotPlayerIds)
      : { data: [] };

  const profMap = new Map<
    string,
    { avatar_url: string | null; specialization: string; batting_style: string; bowling_style: string; city: string | null }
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

  const teamInfoMap = new Map<string, { name: string; shortCode: string }>();
  for (const tt of (teamsRes.data ?? []) as unknown as Array<{
    id: string;
    teams?: Pick<Team, "name" | "short_code"> | null;
  }>) {
    teamInfoMap.set(tt.id, {
      name: tt.teams?.name ?? "Team",
      shortCode: tt.teams?.short_code ?? "TM",
    });
  }

  const lots: LiveLotDTO[] = (
    (lotsRes.data ?? []) as Array<{
      id: string;
      lot_number: number;
      set_name: string;
      player_id: string;
      base_price_paise: number;
      status: AuctionPlayerStatus;
      current_highest_bid_paise: number | null;
      current_highest_team_id: string | null;
      bid_sequence: number;
      lot_ends_at: string | null;
      paused_remaining_seconds: number | null;
      reopened_count: number;
      players?: { player_code?: string; full_name?: string } | null;
    }>
  ).map((l) => {
    const prof = profMap.get(l.player_id);
    const highTeam = l.current_highest_team_id ? teamInfoMap.get(l.current_highest_team_id) : null;
    return {
      id: l.id,
      lotNumber: l.lot_number,
      setName: l.set_name,
      playerId: l.player_id,
      playerCode: l.players?.player_code ?? "",
      fullName: l.players?.full_name ?? "Player",
      avatarUrl: prof?.avatar_url ?? null,
      specialization: prof?.specialization ?? "all_rounder",
      battingStyle: prof?.batting_style ?? "right_hand_bat",
      bowlingStyle: prof?.bowling_style ?? "none",
      city: prof?.city ?? null,
      basePricePaise: Number(l.base_price_paise),
      status: l.status,
      currentHighestBidPaise: l.current_highest_bid_paise != null ? Number(l.current_highest_bid_paise) : null,
      currentHighestTeamId: l.current_highest_team_id,
      currentHighestTeamName: highTeam?.name ?? null,
      currentHighestTeamCode: highTeam?.shortCode ?? null,
      bidSequence: l.bid_sequence,
      lotEndsAt: l.lot_ends_at,
      pausedRemainingSeconds: l.paused_remaining_seconds,
      reopenedCount: l.reopened_count,
    };
  });

  const currentLot =
    lots.find((l) => l.id === sessionRow.current_lot_player_id) ??
    lots.find((l) => l.status === "bidding") ??
    null;

  let bidsForCurrentLot: LiveBidDTO[] = [];
  if (currentLot) {
    const { data: bidsData } = await supabase
      .from("auction_bids")
      .select("id, auction_player_id, tournament_team_id, bid_sequence, amount_paise, is_opening_bid, server_received_at")
      .eq("auction_player_id", currentLot.id)
      .order("bid_sequence", { ascending: false })
      .limit(25);

    bidsForCurrentLot = (
      (bidsData ?? []) as Array<{
        id: string;
        auction_player_id: string;
        tournament_team_id: string;
        bid_sequence: number;
        amount_paise: number;
        is_opening_bid: boolean;
        server_received_at: string;
      }>
    ).map((b) => {
      const ti = teamInfoMap.get(b.tournament_team_id);
      return {
        id: b.id,
        auctionPlayerId: b.auction_player_id,
        tournamentTeamId: b.tournament_team_id,
        teamName: ti?.name ?? "Team",
        teamCode: ti?.shortCode ?? "TM",
        bidSequence: b.bid_sequence,
        amountPaise: Number(b.amount_paise),
        isOpeningBid: b.is_opening_bid,
        serverReceivedAt: b.server_received_at,
      };
    });
  }

  // Compute min remaining base price for minimum squad reserve calculation
  const remainingBasePrices = lots
    .filter((l) => (l.status === "pending" || l.status === "unsold") && l.id !== currentLot?.id)
    .map((l) => l.basePricePaise);
  const minRemainingBase =
    remainingBasePrices.length > 0 ? Math.min(...remainingBasePrices) : 0;
  const reserveEnabled = settings.reserve_min_purse_for_squad ?? true;

  const membersByTeam = new Map<
    string,
    Array<{ playerId: string; fullName: string; acquiredPricePaise: number }>
  >();
  for (const m of (membersRes.data ?? []) as Array<{
    tournament_team_id: string;
    player_id: string;
    acquired_price_paise: number;
    players?: { full_name?: string } | null;
  }>) {
    const arr = membersByTeam.get(m.tournament_team_id) ?? [];
    arr.push({
      playerId: m.player_id,
      fullName: m.players?.full_name ?? "Player",
      acquiredPricePaise: Number(m.acquired_price_paise ?? 0),
    });
    membersByTeam.set(m.tournament_team_id, arr);
  }

  const participatingIds = settings.participating_team_ids ?? [];
  const teams: LiveTeamPurseDTO[] = (
    (teamsRes.data ?? []) as unknown as Array<{
      id: string;
      captain_user_id: string | null;
      initial_purse_paise: number;
      spent_purse_paise: number;
      remaining_purse_paise: number;
      min_squad_size: number;
      max_squad_size: number;
      teams?: Pick<Team, "id" | "name" | "short_code" | "primary_color"> | null;
    }>
  )
    .filter((tt) => participatingIds.length === 0 || participatingIds.includes(tt.id))
    .map((tt) => {
      const members = membersByTeam.get(tt.id) ?? [];
      const minSq = Math.min(tt.min_squad_size, settings.min_squad_size ?? tt.min_squad_size);
      const maxSq = Math.min(tt.max_squad_size, settings.max_squad_size ?? tt.max_squad_size);
      const slotsAfter = Math.max(0, minSq - members.length - 1);
      const requiredReservePaise = reserveEnabled ? slotsAfter * minRemainingBase : 0;
      const remaining = Number(tt.remaining_purse_paise);
      return {
        id: tt.id,
        teamName: tt.teams?.name ?? "Team",
        shortCode: tt.teams?.short_code ?? "TM",
        primaryColor: tt.teams?.primary_color ?? "#0a1628",
        captainUserId: tt.captain_user_id,
        initialPursePaise: Number(tt.initial_purse_paise),
        spentPursePaise: Number(tt.spent_purse_paise),
        remainingPursePaise: remaining,
        squadCount: members.length,
        minSquadSize: minSq,
        maxSquadSize: maxSq,
        requiredReservePaise,
        maxSpendablePaise: Math.max(0, remaining - requiredReservePaise),
        purchasedPlayers: members,
      };
    });

  return {
    serverTime: new Date().toISOString(),
    session: {
      id: sessionRow.id,
      tournamentId,
      tournamentName: (sessionRow.tournaments as { name?: string } | null)?.name ?? "Tournament",
      name: sessionRow.name,
      status: sessionRow.status as AuctionSessionStatus,
      currentLotPlayerId: sessionRow.current_lot_player_id,
      currentBidEndsAt:
        (sessionRow.current_bid_ends_at as string | null | undefined) ?? currentLot?.lotEndsAt ?? null,
      fixedBidIncrementPaise: Number(settings.fixed_bid_increment_paise ?? 2500000),
      minSquadSize: settings.min_squad_size ?? 11,
      maxSquadSize: settings.max_squad_size ?? 18,
      timerSeconds: settings.timer_seconds ?? 60,
      antiSnipeExtendSeconds: settings.anti_snipe_extend_seconds ?? 60,
      reserveMinPurseForSquad: reserveEnabled,
      participatingTeamIds: participatingIds,
    },
    lots,
    currentLot,
    bidsForCurrentLot,
    teams,
    events: ((eventsRes.data ?? []) as Array<{ id: string; event_type: string; summary: string; created_at: string }>).map(
      (e) => ({
        id: e.id,
        eventType: e.event_type,
        summary: e.summary,
        createdAt: e.created_at,
      })
    ),
  };
}

export async function controlAuctionSession(
  sessionId: string,
  action: "start" | "pause" | "resume" | "complete"
) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase.rpc("control_auction_session", {
    p_session_id: sessionId,
    p_action: action,
  });

  if (error) throw new Error(error.message);
  return data;
}
