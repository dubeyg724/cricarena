import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { Team } from "@/domain/types/database";
import { slugify } from "@/lib/utils";

export interface SquadMemberRow {
  id: string;
  tournamentId: string;
  tournamentTeamId: string;
  playerId: string;
  playerCode: string;
  fullName: string;
  avatarUrl: string | null;
  specialization: string;
  squadRole: string;
  jerseyNumber: number | null;
  acquiredPricePaise: number;
  acquiredVia: string;
}

export interface TournamentTeamSummary {
  id: string;
  tournamentId: string;
  teamId: string;
  teamName: string;
  shortCode: string;
  logoUrl: string | null;
  primaryColor: string;
  secondaryColor: string;
  homeCity: string | null;
  initialPursePaise: number;
  remainingPursePaise: number;
  spentPursePaise: number;
  minSquadSize: number;
  maxSquadSize: number;
  captainPlayerId: string | null;
  viceCaptainPlayerId: string | null;
  captainName: string | null;
  viceCaptainName: string | null;
  members: SquadMemberRow[];
}

export interface PurseLedgerRow {
  id: string;
  tournamentId: string;
  tournamentTeamId: string;
  teamName: string;
  transactionType: string;
  amountDeltaPaise: number;
  balanceAfterPaise: number;
  referenceNote: string;
  createdAt: string;
}

export async function listGlobalTeams(): Promise<Team[]> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("teams")
    .select(
      "id, name, short_code, slug, logo_url, primary_color, secondary_color, home_city, owner_name"
    )
    .order("name", { ascending: true });
  if (error) return [];
  return (data ?? []) as Team[];
}

export async function createGlobalTeam(input: {
  name: string;
  shortCode: string;
  logoUrl?: string;
  primaryColor: string;
  secondaryColor: string;
  homeCity?: string;
  ownerName?: string;
}): Promise<Team> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data: userRes } = await supabase.auth.getUser();
  if (!userRes.user) throw new Error("Authentication required.");

  const slug = `${slugify(input.name)}-${Date.now().toString(36).slice(-4)}`;
  const { data, error } = await supabase
    .from("teams")
    .insert({
      name: input.name,
      short_code: input.shortCode.toUpperCase(),
      slug,
      logo_url: input.logoUrl || null,
      primary_color: input.primaryColor,
      secondary_color: input.secondaryColor,
      home_city: input.homeCity || null,
      owner_name: input.ownerName || null,
      created_by: userRes.user.id,
    })
    .select("*")
    .single();

  if (error) throw new Error(error.message);
  return data as Team;
}

export async function updateGlobalTeam(
  id: string,
  input: {
    name: string;
    shortCode: string;
    logoUrl?: string;
    primaryColor: string;
    secondaryColor: string;
    homeCity?: string;
    ownerName?: string;
  }
): Promise<Team> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase
    .from("teams")
    .update({
      name: input.name,
      short_code: input.shortCode.toUpperCase(),
      logo_url: input.logoUrl || null,
      primary_color: input.primaryColor,
      secondary_color: input.secondaryColor,
      home_city: input.homeCity || null,
      owner_name: input.ownerName || null,
    })
    .eq("id", id)
    .select("*")
    .single();

  if (error) throw new Error(error.message);
  return data as Team;
}

export async function deleteGlobalTeam(id: string): Promise<void> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { error } = await supabase.from("teams").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export async function listTournamentTeamSummaries(
  tournamentId: string
): Promise<TournamentTeamSummary[]> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return [];

  const [ttRes, membersRes] = await Promise.all([
    supabase
      .from("tournament_teams")
      .select(
        "id, tournament_id, team_id, initial_purse_paise, remaining_purse_paise, spent_purse_paise, min_squad_size, max_squad_size, captain_player_id, vice_captain_player_id, teams(id, name, short_code, logo_url, primary_color, secondary_color, home_city)"
      )
      .eq("tournament_id", tournamentId)
      .order("created_at", { ascending: true }),
    supabase
      .from("team_members")
      .select(
        "id, tournament_id, tournament_team_id, player_id, squad_role, jersey_number, acquired_price_paise, acquired_via, players(id, player_code, full_name)"
      )
      .eq("tournament_id", tournamentId)
      .eq("is_active", true),
  ]);

  if (ttRes.error) return [];

  const squadPlayerIds = Array.from(
    new Set(
      ((membersRes.data ?? []) as Array<{ player_id: string }>).map((m) => m.player_id)
    )
  );
  const profilesRes =
    squadPlayerIds.length > 0
      ? await supabase
          .from("player_profiles")
          .select("player_id, avatar_url, specialization")
          .in("player_id", squadPlayerIds)
      : { data: [] };

  const profMap = new Map<string, { avatar_url: string | null; specialization: string }>();
  for (const p of (profilesRes.data ?? []) as Array<{
    player_id: string;
    avatar_url: string | null;
    specialization: string;
  }>) {
    profMap.set(p.player_id, p);
  }

  const membersByTeam = new Map<string, SquadMemberRow[]>();
  const playerNameById = new Map<string, string>();
  for (const m of (membersRes.data ?? []) as unknown as Array<{
    id: string;
    tournament_id: string;
    tournament_team_id: string;
    player_id: string;
    squad_role: string;
    jersey_number: number | null;
    acquired_price_paise: number;
    acquired_via: string;
    players?: { id: string; player_code: string; full_name: string } | null;
  }>) {
    const prof = profMap.get(m.player_id);
    const fullName = m.players?.full_name ?? "Player";
    playerNameById.set(m.player_id, fullName);
    const list = membersByTeam.get(m.tournament_team_id) ?? [];
    list.push({
      id: m.id,
      tournamentId: m.tournament_id,
      tournamentTeamId: m.tournament_team_id,
      playerId: m.player_id,
      playerCode: m.players?.player_code ?? "",
      fullName,
      avatarUrl: prof?.avatar_url ?? null,
      specialization: prof?.specialization ?? "all_rounder",
      squadRole: m.squad_role,
      jerseyNumber: m.jersey_number,
      acquiredPricePaise: Number(m.acquired_price_paise ?? 0),
      acquiredVia: m.acquired_via,
    });
    membersByTeam.set(m.tournament_team_id, list);
  }

  return (
    (ttRes.data ?? []) as unknown as Array<{
      id: string;
      tournament_id: string;
      team_id: string;
      initial_purse_paise: number;
      remaining_purse_paise: number;
      spent_purse_paise: number;
      min_squad_size: number;
      max_squad_size: number;
      captain_player_id: string | null;
      vice_captain_player_id: string | null;
      teams?: Pick<
        Team,
        "id" | "name" | "short_code" | "logo_url" | "primary_color" | "secondary_color" | "home_city"
      > | null;
    }>
  ).map((tt) => ({
    id: tt.id,
    tournamentId: tt.tournament_id,
    teamId: tt.team_id,
    teamName: tt.teams?.name ?? "Team",
    shortCode: tt.teams?.short_code ?? "TM",
    logoUrl: tt.teams?.logo_url ?? null,
    primaryColor: tt.teams?.primary_color ?? "#0a1628",
    secondaryColor: tt.teams?.secondary_color ?? "#10b981",
    homeCity: tt.teams?.home_city ?? null,
    initialPursePaise: Number(tt.initial_purse_paise ?? 0),
    remainingPursePaise: Number(tt.remaining_purse_paise ?? 0),
    spentPursePaise: Number(tt.spent_purse_paise ?? 0),
    minSquadSize: tt.min_squad_size,
    maxSquadSize: tt.max_squad_size,
    captainPlayerId: tt.captain_player_id,
    viceCaptainPlayerId: tt.vice_captain_player_id,
    captainName: tt.captain_player_id ? playerNameById.get(tt.captain_player_id) ?? null : null,
    viceCaptainName: tt.vice_captain_player_id
      ? playerNameById.get(tt.vice_captain_player_id) ?? null
      : null,
    members: membersByTeam.get(tt.id) ?? [],
  }));
}

export async function listPurseLedger(tournamentId: string): Promise<PurseLedgerRow[]> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("purse_transactions")
    .select(
      "id, tournament_id, tournament_team_id, transaction_type, amount_delta_paise, balance_after_paise, reference_note, created_at, tournament_teams(teams(name))"
    )
    .eq("tournament_id", tournamentId)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) return [];

  return (
    (data ?? []) as Array<{
      id: string;
      tournament_id: string;
      tournament_team_id: string;
      transaction_type: string;
      amount_delta_paise: number;
      balance_after_paise: number;
      reference_note: string;
      created_at: string;
      tournament_teams?: { teams?: { name?: string } | null } | null;
    }>
  ).map((tx) => ({
    id: tx.id,
    tournamentId: tx.tournament_id,
    tournamentTeamId: tx.tournament_team_id,
    teamName: tx.tournament_teams?.teams?.name ?? "Team",
    transactionType: tx.transaction_type,
    amountDeltaPaise: Number(tx.amount_delta_paise),
    balanceAfterPaise: Number(tx.balance_after_paise),
    referenceNote: tx.reference_note,
    createdAt: tx.created_at,
  }));
}

export async function registerTeamForTournament(input: {
  tournamentId: string;
  teamId: string;
  initialPursePaise: number;
  minSquadSize: number;
  maxSquadSize: number;
}) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase.rpc("register_team_for_tournament", {
    p_tournament_id: input.tournamentId,
    p_team_id: input.teamId,
    p_initial_purse_paise: input.initialPursePaise,
    p_min_squad_size: input.minSquadSize,
    p_max_squad_size: input.maxSquadSize,
  });

  if (error) throw new Error(error.message);
  return data;
}

export async function addSquadMember(input: {
  tournamentId: string;
  tournamentTeamId: string;
  playerId: string;
  registrationId?: string | null;
  squadRole: "player" | "captain" | "vice_captain" | "wicket_keeper";
  jerseyNumber?: number | null;
}) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase
    .from("team_members")
    .insert({
      tournament_id: input.tournamentId,
      tournament_team_id: input.tournamentTeamId,
      player_id: input.playerId,
      registration_id: input.registrationId ?? null,
      squad_role: input.squadRole,
      jersey_number: input.jerseyNumber ?? null,
      acquired_price_paise: 0,
      acquired_via: "direct_assign",
      is_active: true,
    })
    .select("*")
    .single();

  if (error) throw new Error(error.message);
  return data;
}

export async function removeSquadMember(memberId: string) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { error } = await supabase.from("team_members").delete().eq("id", memberId);
  if (error) throw new Error(error.message);
}

export async function assignTeamLeadership(input: {
  tournamentTeamId: string;
  captainPlayerId?: string | null;
  viceCaptainPlayerId?: string | null;
}) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase.rpc("assign_team_leadership", {
    p_tournament_team_id: input.tournamentTeamId,
    p_captain_player_id: input.captainPlayerId ?? null,
    p_vice_captain_player_id: input.viceCaptainPlayerId ?? null,
  });

  if (error) throw new Error(error.message);
  return data;
}

export async function adjustTeamPurse(input: {
  tournamentTeamId: string;
  newRemainingPursePaise: number;
  newInitialPursePaise?: number;
  note?: string;
}) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase.rpc("adjust_team_purse", {
    p_tournament_team_id: input.tournamentTeamId,
    p_new_remaining_purse_paise: input.newRemainingPursePaise,
    p_new_initial_purse_paise: input.newInitialPursePaise ?? null,
    p_note: input.note || null,
  });

  if (error) throw new Error(error.message);
  return data;
}
