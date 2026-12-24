import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { DismissalType, ExtraType, MatchSummary } from "@/domain/types/database";

export async function listMatches(limit = 20): Promise<MatchSummary[]> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("matches")
    .select("*")
    .order("scheduled_at", { ascending: false })
    .limit(limit);

  if (error) return [];
  return (data ?? []) as MatchSummary[];
}

export async function recordDelivery(input: {
  matchInningsId: string;
  bowlerId: string;
  strikerId: string;
  nonStrikerId: string;
  runsOffBat: number;
  extraType?: ExtraType | null;
  extraRuns?: number;
  dismissalType?: DismissalType | null;
  dismissedPlayerId?: string | null;
  fielderId?: string | null;
  commentary?: string;
  isFreeHit?: boolean;
}) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase.rpc("record_delivery", {
    p_match_innings_id: input.matchInningsId,
    p_bowler_id: input.bowlerId,
    p_striker_id: input.strikerId,
    p_non_striker_id: input.nonStrikerId,
    p_runs_off_bat: input.runsOffBat,
    p_extra_type: input.extraType ?? null,
    p_extra_runs: input.extraRuns ?? 0,
    p_dismissal_type: input.dismissalType ?? null,
    p_dismissed_player_id: input.dismissedPlayerId ?? null,
    p_fielder_id: input.fielderId ?? null,
    p_commentary: input.commentary ?? null,
    p_is_free_hit: input.isFreeHit ?? false,
  });

  if (error) throw new Error(error.message);
  return data;
}

export async function correctDelivery(input: {
  deliveryId: string;
  reason: string;
  runsOffBat: number;
  extraType?: ExtraType | null;
  extraRuns?: number;
  dismissalType?: DismissalType | null;
  dismissedPlayerId?: string | null;
  fielderId?: string | null;
}) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase.rpc("correct_delivery", {
    p_delivery_id: input.deliveryId,
    p_reason: input.reason,
    p_runs_off_bat: input.runsOffBat,
    p_extra_type: input.extraType ?? null,
    p_extra_runs: input.extraRuns ?? 0,
    p_dismissal_type: input.dismissalType ?? null,
    p_dismissed_player_id: input.dismissedPlayerId ?? null,
    p_fielder_id: input.fielderId ?? null,
  });

  if (error) throw new Error(error.message);
  return data;
}
