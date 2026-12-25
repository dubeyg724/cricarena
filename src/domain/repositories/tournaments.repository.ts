import "server-only";
import { cache } from "react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type {
  RegistrationStatus,
  Season,
  Tournament,
  TournamentRegistration,
  TournamentSettings,
  TournamentStatus,
} from "@/domain/types/database";
import { slugify } from "@/lib/utils";

export interface RegistrationRowWithDetails extends TournamentRegistration {
  status_history?: Array<{
    from: string | null;
    to: string;
    at: string;
    by?: string | null;
    source?: string | null;
    reason?: string | null;
  }>;
  submitted_by?: string | null;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
}

export const listSeasons = cache(async (): Promise<Season[]> => {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("seasons")
    .select("id, name, slug, year, start_date, end_date, is_active")
    .order("year", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) return [];
  return (data ?? []) as Season[];
});

export async function createSeason(input: {
  name: string;
  year: number;
  startDate?: string;
  endDate?: string;
  isActive?: boolean;
}): Promise<Season> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data: userRes } = await supabase.auth.getUser();
  if (!userRes.user) throw new Error("Authentication required.");

  const slug = `${slugify(input.name)}-${input.year}-${Date.now().toString(36).slice(-4)}`;
  const { data, error } = await supabase
    .from("seasons")
    .insert({
      name: input.name,
      slug,
      year: input.year,
      start_date: input.startDate || null,
      end_date: input.endDate || null,
      is_active: input.isActive ?? true,
      created_by: userRes.user.id,
    })
    .select("*")
    .single();

  if (error) throw new Error(error.message);
  return data as Season;
}

export const listTournaments = cache(async (status?: TournamentStatus): Promise<Tournament[]> => {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return [];

  let query = supabase
    .from("tournaments")
    .select(
      "id, season_id, name, short_name, slug, season_label, format, overs_per_innings, status, city, venue_summary, banner_url, logo_url, description, currency_code, start_date, end_date, registration_opens_at, registration_closes_at, is_published, created_at"
    )
    .order("created_at", { ascending: false });

  if (status) {
    query = query.eq("status", status);
  }

  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []) as Tournament[];
});

export const listOpenTournaments = cache(async (): Promise<Tournament[]> => {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("tournaments")
    .select(
      "id, season_id, name, short_name, slug, season_label, format, overs_per_innings, status, city, venue_summary, banner_url, logo_url, description, currency_code, start_date, end_date, registration_opens_at, registration_closes_at, is_published, created_at"
    )
    .eq("status", "registration_open")
    .order("start_date", { ascending: true });

  if (error) return [];
  return (data ?? []) as Tournament[];
});

export async function getTournamentWithSettings(
  id: string
): Promise<{ tournament: Tournament; settings: TournamentSettings | null } | null> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return null;

  const [tRes, sRes] = await Promise.all([
    supabase
      .from("tournaments")
      .select(
        "id, season_id, name, short_name, slug, season_label, format, overs_per_innings, status, city, venue_summary, banner_url, logo_url, description, currency_code, start_date, end_date, registration_opens_at, registration_closes_at, is_published, created_at"
      )
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("tournament_settings")
      .select(
        "tournament_id, default_initial_purse_paise, default_base_price_paise, default_bid_increment_paise, min_squad_size, max_squad_size, max_overseas_players, allow_self_registration, require_registration_approval, super_over_enabled, balls_per_over, points_for_win, points_for_tie, points_for_no_result, points_for_loss"
      )
      .eq("tournament_id", id)
      .maybeSingle(),
  ]);

  if (tRes.error || !tRes.data) return null;
  return {
    tournament: tRes.data as Tournament,
    settings: (sRes.data as TournamentSettings | null) ?? null,
  };
}

export async function createTournament(input: {
  seasonId?: string | null;
  name: string;
  shortName: string;
  seasonLabel: string;
  format: Tournament["format"];
  oversPerInnings: number;
  status?: TournamentStatus;
  city?: string;
  venueSummary?: string;
  description?: string;
  startDate?: string;
  endDate?: string;
  isPublished?: boolean;
}): Promise<Tournament> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data: userRes } = await supabase.auth.getUser();
  if (!userRes.user) throw new Error("Authentication required.");

  const slug = `${slugify(input.name)}-${Date.now().toString(36)}`;

  const { data, error } = await supabase
    .from("tournaments")
    .insert({
      season_id: input.seasonId ?? null,
      name: input.name,
      short_name: input.shortName,
      slug,
      season_label: input.seasonLabel,
      format: input.format,
      overs_per_innings: input.oversPerInnings,
      status: input.status ?? "draft",
      city: input.city || null,
      venue_summary: input.venueSummary || null,
      description: input.description || null,
      start_date: input.startDate || null,
      end_date: input.endDate || null,
      is_published: input.isPublished ?? false,
      created_by: userRes.user.id,
    })
    .select("*")
    .single();

  if (error) throw new Error(error.message);
  return data as Tournament;
}

export async function updateTournament(
  id: string,
  input: Partial<{
    seasonId: string | null;
    name: string;
    shortName: string;
    seasonLabel: string;
    format: Tournament["format"];
    oversPerInnings: number;
    status: TournamentStatus;
    city: string;
    venueSummary: string;
    description: string;
    startDate: string;
    endDate: string;
    isPublished: boolean;
  }>
): Promise<Tournament> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const patch: Record<string, unknown> = {};
  if (input.seasonId !== undefined) patch.season_id = input.seasonId;
  if (input.name !== undefined) patch.name = input.name;
  if (input.shortName !== undefined) patch.short_name = input.shortName;
  if (input.seasonLabel !== undefined) patch.season_label = input.seasonLabel;
  if (input.format !== undefined) patch.format = input.format;
  if (input.oversPerInnings !== undefined) patch.overs_per_innings = input.oversPerInnings;
  if (input.status !== undefined) patch.status = input.status;
  if (input.city !== undefined) patch.city = input.city || null;
  if (input.venueSummary !== undefined) patch.venue_summary = input.venueSummary || null;
  if (input.description !== undefined) patch.description = input.description || null;
  if (input.startDate !== undefined) patch.start_date = input.startDate || null;
  if (input.endDate !== undefined) patch.end_date = input.endDate || null;
  if (input.isPublished !== undefined) patch.is_published = input.isPublished;

  const { data, error } = await supabase
    .from("tournaments")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();

  if (error) throw new Error(error.message);
  return data as Tournament;
}

export async function deleteTournament(id: string): Promise<void> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { error } = await supabase.rpc("delete_tournament_safely", {
    p_tournament_id: id,
  });
  if (error) throw new Error(error.message);
}

export async function updateTournamentSettings(input: {
  tournamentId: string;
  defaultInitialPursePaise: number;
  defaultBasePricePaise: number;
  defaultBidIncrementPaise: number;
  minSquadSize: number;
  maxSquadSize: number;
  maxOverseasPlayers?: number | null;
  allowSelfRegistration: boolean;
  requireRegistrationApproval: boolean;
  superOverEnabled: boolean;
  ballsPerOver: number;
  pointsForWin: number;
  pointsForTie: number;
  pointsForNoResult: number;
  pointsForLoss: number;
}): Promise<TournamentSettings> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data: userRes } = await supabase.auth.getUser();

  const { data, error } = await supabase
    .from("tournament_settings")
    .upsert({
      tournament_id: input.tournamentId,
      default_initial_purse_paise: input.defaultInitialPursePaise,
      default_base_price_paise: input.defaultBasePricePaise,
      default_bid_increment_paise: input.defaultBidIncrementPaise,
      min_squad_size: input.minSquadSize,
      max_squad_size: input.maxSquadSize,
      max_overseas_players: input.maxOverseasPlayers ?? null,
      allow_self_registration: input.allowSelfRegistration,
      require_registration_approval: input.requireRegistrationApproval,
      super_over_enabled: input.superOverEnabled,
      balls_per_over: input.ballsPerOver,
      points_for_win: input.pointsForWin,
      points_for_tie: input.pointsForTie,
      points_for_no_result: input.pointsForNoResult,
      points_for_loss: input.pointsForLoss,
      updated_by: userRes.user?.id ?? null,
    })
    .select("*")
    .single();

  if (error) throw new Error(error.message);
  return data as TournamentSettings;
}

export async function listPendingRegistrations(limit = 20): Promise<TournamentRegistration[]> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("tournament_registrations")
    .select("*, players(id, player_code, full_name, primary_email), tournaments(id, name, short_name)")
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(limit);

  if (error) return [];
  return (data ?? []) as unknown as TournamentRegistration[];
}

export async function listTournamentRegistrations(
  tournamentId: string,
  status?: RegistrationStatus
): Promise<RegistrationRowWithDetails[]> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return [];

  let query = supabase
    .from("tournament_registrations")
    .select(
      "id, tournament_id, player_id, status, source, requested_base_price_paise, approved_base_price_paise, playing_role_snapshot, notes, rejection_reason, status_history, submitted_by, reviewed_by, reviewed_at, created_at, players(id, player_code, full_name, primary_email)"
    )
    .eq("tournament_id", tournamentId)
    .order("created_at", { ascending: false });

  if (status) {
    query = query.eq("status", status);
  }

  const { data, error } = await query;
  if (error) return [];
  return (data ?? []) as unknown as RegistrationRowWithDetails[];
}
