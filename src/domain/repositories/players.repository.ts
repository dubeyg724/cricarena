import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type {
  BattingStyle,
  BowlingStyle,
  Player,
  PlayerProfile,
  PlayerSpecialization,
  RegistrationStatus,
  TournamentRegistration,
} from "@/domain/types/database";

export interface PlayerDirectoryEntry extends Player {
  profile: PlayerProfile | null;
  tournamentsCount: number;
}

export interface PlayerParticipationRow {
  registrationId: string;
  tournamentId: string;
  tournamentName: string;
  seasonLabel: string;
  status: RegistrationStatus;
  source: string;
  requestedBasePricePaise: number;
  approvedBasePricePaise: number | null;
  rejectionReason: string | null;
  createdAt: string;
  teamName: string | null;
}

export interface PlayerCareerSnapshot {
  tournaments_played: number;
  matches_played: number;
  runs_scored: number;
  batting_average: number;
  batting_strike_rate: number;
  wickets: number;
  bowling_economy: number;
  catches: number;
  stumpings: number;
  run_outs: number;
}

export async function listPlayers(
  limit = 100,
  options?: { includeTournamentCount?: boolean }
): Promise<PlayerDirectoryEntry[]> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return [];

  const includeTournamentCount = options?.includeTournamentCount ?? true;

  const playersRes = await supabase
    .from("players")
    .select(
      "id, player_code, user_id, primary_email, primary_phone, full_name, date_of_birth, is_active, created_at"
    )
    .order("created_at", { ascending: false })
    .limit(limit);

  if (playersRes.error) throw new Error(playersRes.error.message);
  const players = (playersRes.data ?? []) as Player[];
  if (players.length === 0) return [];

  const playerIds = players.map((p) => p.id);
  const [profilesRes, regsRes] = await Promise.all([
    supabase
      .from("player_profiles")
      .select(
        "player_id, avatar_url, jersey_number, specialization, batting_style, bowling_style, city, state, country, is_overseas, default_base_price_paise"
      )
      .in("player_id", playerIds),
    includeTournamentCount
      ? supabase
          .from("tournament_registrations")
          .select("player_id")
          .in("player_id", playerIds)
      : Promise.resolve({ data: [] as Array<{ player_id: string }> }),
  ]);

  const profileMap = new Map<string, PlayerProfile>();
  for (const pp of (profilesRes.data ?? []) as PlayerProfile[]) {
    profileMap.set(pp.player_id, pp);
  }

  const countMap = new Map<string, number>();
  for (const r of (regsRes.data ?? []) as Array<{ player_id: string }>) {
    countMap.set(r.player_id, (countMap.get(r.player_id) ?? 0) + 1);
  }

  return players.map((p) => ({
    ...p,
    profile: profileMap.get(p.id) ?? null,
    tournamentsCount: countMap.get(p.id) ?? 0,
  }));
}

export interface PlayersPageResult {
  items: PlayerDirectoryEntry[];
  totalCount: number;
  page: number;
  pageSize: number;
}

export async function listPlayersPage(options: {
  page?: number;
  pageSize?: number;
  search?: string;
  specialization?: PlayerSpecialization | "all";
}): Promise<PlayersPageResult> {
  const supabase = await createServerSupabaseClient();
  const pageSize = Math.min(Math.max(options.pageSize ?? 25, 1), 100);
  const page = Math.max(options.page ?? 1, 1);

  if (!supabase) {
    return { items: [], totalCount: 0, page, pageSize };
  }

  const q = (options.search ?? "").trim();
  const spec = options.specialization && options.specialization !== "all" ? options.specialization : null;

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const baseSelect = spec
    ? "id, player_code, user_id, primary_email, primary_phone, full_name, date_of_birth, is_active, created_at, player_profiles!inner(player_id, avatar_url, jersey_number, specialization, batting_style, bowling_style, city, state, country, is_overseas, default_base_price_paise)"
    : "id, player_code, user_id, primary_email, primary_phone, full_name, date_of_birth, is_active, created_at";

  let query = supabase
    .from("players")
    .select(baseSelect, { count: "exact" })
    .eq("is_active", true)
    .order("created_at", { ascending: false })
    .range(from, to);

  if (spec) {
    query = query.eq("player_profiles.specialization", spec);
  }
  if (q) {
    const safeQ = q.replaceAll(",", " ");
    query = query.or(
      `full_name.ilike.%${safeQ}%,player_code.ilike.%${safeQ}%,primary_email.ilike.%${safeQ}%,primary_phone.ilike.%${safeQ}%`
    );
  }

  const playersRes = await query;
  if (playersRes.error) throw new Error(playersRes.error.message);

  const rawRows = (playersRes.data ?? []) as unknown as Array<
    Player & { player_profiles?: PlayerProfile | PlayerProfile[] | null }
  >;
  const totalCount = playersRes.count ?? 0;
  if (rawRows.length === 0) {
    return { items: [], totalCount, page, pageSize };
  }

  const players: Player[] = rawRows.map((row) => ({
    id: row.id,
    player_code: row.player_code,
    user_id: row.user_id,
    primary_email: row.primary_email,
    primary_phone: row.primary_phone,
    full_name: row.full_name,
    date_of_birth: row.date_of_birth,
    is_active: row.is_active,
    created_at: row.created_at,
  }));

  const profileMap = new Map<string, PlayerProfile>();
  if (spec) {
    for (const row of rawRows) {
      const joined = Array.isArray(row.player_profiles)
        ? row.player_profiles[0]
        : row.player_profiles;
      if (joined) profileMap.set(row.id, joined);
    }
  }

  const playerIds = players.map((p) => p.id);
  const [profilesRes, regsRes] = await Promise.all([
    spec
      ? Promise.resolve({ data: [] as PlayerProfile[] })
      : supabase
          .from("player_profiles")
          .select(
            "player_id, avatar_url, jersey_number, specialization, batting_style, bowling_style, city, state, country, is_overseas, default_base_price_paise"
          )
          .in("player_id", playerIds),
    supabase
      .from("tournament_registrations")
      .select("player_id")
      .in("player_id", playerIds),
  ]);

  if (!spec) {
    for (const pp of (profilesRes.data ?? []) as PlayerProfile[]) {
      profileMap.set(pp.player_id, pp);
    }
  }

  const countMap = new Map<string, number>();
  for (const r of (regsRes.data ?? []) as Array<{ player_id: string }>) {
    countMap.set(r.player_id, (countMap.get(r.player_id) ?? 0) + 1);
  }

  return {
    items: players.map((p) => ({
      ...p,
      profile: profileMap.get(p.id) ?? null,
      tournamentsCount: countMap.get(p.id) ?? 0,
    })),
    totalCount,
    page,
    pageSize,
  };
}

export async function getPlayerByUserId(userId: string): Promise<{
  player: Player;
  profile: PlayerProfile | null;
} | null> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return null;

  const { data: player, error } = await supabase
    .from("players")
    .select(
      "id, player_code, user_id, primary_email, primary_phone, full_name, date_of_birth, is_active, created_at"
    )
    .eq("user_id", userId)
    .maybeSingle();

  if (error || !player) return null;

  const { data: profile } = await supabase
    .from("player_profiles")
    .select(
      "player_id, avatar_url, jersey_number, specialization, batting_style, bowling_style, city, state, country, is_overseas, default_base_price_paise"
    )
    .eq("player_id", player.id)
    .maybeSingle();

  return { player: player as Player, profile: (profile as PlayerProfile | null) ?? null };
}

export async function getPlayerFullDetails(playerId: string): Promise<{
  player: Player;
  profile: PlayerProfile | null;
  participations: PlayerParticipationRow[];
  careerStats: PlayerCareerSnapshot | null;
} | null> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return null;

  const [playerRes, profileRes, regsRes, membersRes, careerRes] = await Promise.all([
    supabase
      .from("players")
      .select(
        "id, player_code, user_id, primary_email, primary_phone, full_name, date_of_birth, is_active, created_at"
      )
      .eq("id", playerId)
      .maybeSingle(),
    supabase
      .from("player_profiles")
      .select(
        "player_id, avatar_url, jersey_number, specialization, batting_style, bowling_style, city, state, country, is_overseas, default_base_price_paise"
      )
      .eq("player_id", playerId)
      .maybeSingle(),
    supabase
      .from("tournament_registrations")
      .select(
        "id, tournament_id, status, source, requested_base_price_paise, approved_base_price_paise, rejection_reason, created_at, tournaments(id, name, season_label)"
      )
      .eq("player_id", playerId)
      .order("created_at", { ascending: false }),
    supabase
      .from("team_members")
      .select("tournament_id, tournament_teams(teams(name))")
      .eq("player_id", playerId),
    supabase
      .from("player_career_stats")
      .select(
        "tournaments_played, matches_played, runs_scored, batting_average, batting_strike_rate, wickets, bowling_economy, catches, stumpings, run_outs"
      )
      .eq("player_id", playerId)
      .maybeSingle(),
  ]);

  if (playerRes.error || !playerRes.data) return null;

  const teamByTournament = new Map<string, string>();
  for (const m of (membersRes.data ?? []) as Array<{
    tournament_id: string;
    tournament_teams?: { teams?: { name?: string } | null } | null;
  }>) {
    const teamName = m.tournament_teams?.teams?.name;
    if (teamName) teamByTournament.set(m.tournament_id, teamName);
  }

  const participations: PlayerParticipationRow[] = (
    (regsRes.data ?? []) as Array<{
      id: string;
      tournament_id: string;
      status: RegistrationStatus;
      source: string;
      requested_base_price_paise: number;
      approved_base_price_paise: number | null;
      rejection_reason: string | null;
      created_at: string;
      tournaments?: { name?: string; season_label?: string } | null;
    }>
  ).map((r) => ({
    registrationId: r.id,
    tournamentId: r.tournament_id,
    tournamentName: r.tournaments?.name ?? "Tournament",
    seasonLabel: r.tournaments?.season_label ?? "",
    status: r.status,
    source: r.source,
    requestedBasePricePaise: r.requested_base_price_paise,
    approvedBasePricePaise: r.approved_base_price_paise,
    rejectionReason: r.rejection_reason,
    createdAt: r.created_at,
    teamName: teamByTournament.get(r.tournament_id) ?? null,
  }));

  return {
    player: playerRes.data as Player,
    profile: (profileRes.data as PlayerProfile | null) ?? null,
    participations,
    careerStats: (careerRes.data as PlayerCareerSnapshot | null) ?? null,
  };
}

export async function createCentralPlayer(input: {
  fullName: string;
  primaryEmail?: string;
  primaryPhone?: string;
  dateOfBirth?: string;
  specialization: PlayerSpecialization;
  battingStyle: BattingStyle;
  bowlingStyle: BowlingStyle;
  jerseyNumber?: number | null;
  city?: string;
  state?: string;
  country?: string;
  isOverseas?: boolean;
  avatarUrl?: string;
  bio?: string;
  defaultBasePricePaise: number;
  userId?: string | null;
  actorUserId?: string;
}): Promise<Player> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const resolvedActorId =
    input.actorUserId ?? (await supabase.auth.getUser()).data.user?.id;
  if (!resolvedActorId) throw new Error("Authentication required.");

  const { data: player, error: pErr } = await supabase
    .from("players")
    .insert({
      player_code: "", // auto-generated by trigger CRIC-XXXXX
      user_id: input.userId ?? null,
      full_name: input.fullName,
      primary_email: input.primaryEmail || null,
      primary_phone: input.primaryPhone || null,
      date_of_birth: input.dateOfBirth || null,
      created_by: resolvedActorId,
    })
    .select(
      "id, player_code, user_id, primary_email, primary_phone, full_name, date_of_birth, is_active, created_at"
    )
    .single();

  if (pErr) throw new Error(pErr.message);

  const { error: ppErr } = await supabase.from("player_profiles").insert({
    player_id: player.id,
    specialization: input.specialization,
    batting_style: input.battingStyle,
    bowling_style: input.bowlingStyle,
    jersey_number: input.jerseyNumber ?? null,
    city: input.city || null,
    state: input.state || null,
    country: input.country || "India",
    is_overseas: input.isOverseas ?? false,
    avatar_url: input.avatarUrl || null,
    bio: input.bio || null,
    default_base_price_paise: input.defaultBasePricePaise,
  });

  if (ppErr) throw new Error(ppErr.message);
  return player as Player;
}

export async function updateCentralPlayer(
  playerId: string,
  input: {
    fullName: string;
    primaryEmail?: string;
    primaryPhone?: string;
    dateOfBirth?: string;
    specialization: PlayerSpecialization;
    battingStyle: BattingStyle;
    bowlingStyle: BowlingStyle;
    jerseyNumber?: number | null;
    city?: string;
    state?: string;
    country?: string;
    isOverseas?: boolean;
    avatarUrl?: string;
    bio?: string;
    defaultBasePricePaise: number;
  }
): Promise<void> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { error: pErr } = await supabase
    .from("players")
    .update({
      full_name: input.fullName,
      primary_email: input.primaryEmail || null,
      primary_phone: input.primaryPhone || null,
      date_of_birth: input.dateOfBirth || null,
    })
    .eq("id", playerId);

  if (pErr) throw new Error(pErr.message);

  const { error: ppErr } = await supabase.from("player_profiles").upsert({
    player_id: playerId,
    specialization: input.specialization,
    batting_style: input.battingStyle,
    bowling_style: input.bowlingStyle,
    jersey_number: input.jerseyNumber ?? null,
    city: input.city || null,
    state: input.state || null,
    country: input.country || "India",
    is_overseas: input.isOverseas ?? false,
    avatar_url: input.avatarUrl || null,
    bio: input.bio || null,
    default_base_price_paise: input.defaultBasePricePaise,
  });

  if (ppErr) throw new Error(ppErr.message);
}

export async function detectDuplicatePlayers(params: {
  fullName: string;
  email?: string;
  phone?: string;
  dateOfBirth?: string;
}): Promise<
  Array<{
    player_id: string;
    player_code: string;
    full_name: string;
    primary_email: string | null;
    primary_phone: string | null;
    date_of_birth: string | null;
    match_score: number;
    match_reasons: string[];
  }>
> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return [];

  const { data, error } = await supabase.rpc("detect_duplicate_players", {
    p_full_name: params.fullName,
    p_email: params.email || null,
    p_phone: params.phone || null,
    p_date_of_birth: params.dateOfBirth || null,
  });

  if (error) return [];
  return data ?? [];
}

export async function registerPlayerForTournament(input: {
  tournamentId: string;
  playerId: string;
  source: "self" | "admin" | "import";
  requestedBasePricePaise?: number;
  notes?: string;
}): Promise<TournamentRegistration> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase.rpc("register_player_for_tournament", {
    p_tournament_id: input.tournamentId,
    p_player_id: input.playerId,
    p_source: input.source,
    p_requested_base_price_paise: input.requestedBasePricePaise ?? null,
    p_notes: input.notes ?? null,
  });

  if (error) throw new Error(error.message);
  return data as TournamentRegistration;
}

export async function reviewRegistration(input: {
  registrationId: string;
  status: "approved" | "rejected" | "withdrawn";
  approvedBasePricePaise?: number;
  rejectionReason?: string;
}): Promise<TournamentRegistration> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase.rpc("review_tournament_registration", {
    p_registration_id: input.registrationId,
    p_new_status: input.status,
    p_approved_base_price_paise: input.approvedBasePricePaise ?? null,
    p_rejection_reason: input.rejectionReason ?? null,
  });

  if (error) throw new Error(error.message);
  return data as TournamentRegistration;
}

export async function withdrawOwnRegistration(
  registrationId: string,
  reason?: string
): Promise<TournamentRegistration> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase.rpc("withdraw_own_registration", {
    p_registration_id: registrationId,
    p_reason: reason ?? null,
  });

  if (error) throw new Error(error.message);
  return data as TournamentRegistration;
}
