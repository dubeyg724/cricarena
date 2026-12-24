import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { AuctionSession } from "@/domain/types/database";

export async function listAuctionSessions(): Promise<AuctionSession[]> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("auction_sessions")
    .select("*, auction_settings(*)")
    .order("created_at", { ascending: false });

  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as AuctionSession[];
}

export async function placeAuctionBid(input: {
  auctionPlayerId: string;
  tournamentTeamId: string;
  amountPaise: number;
  expectedSequence?: number;
}) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase.rpc("place_auction_bid", {
    p_auction_player_id: input.auctionPlayerId,
    p_tournament_team_id: input.tournamentTeamId,
    p_amount_paise: input.amountPaise,
    p_expected_sequence: input.expectedSequence ?? null,
  });

  if (error) throw new Error(error.message);
  return data;
}

export async function finalizeAuctionLot(input: {
  auctionPlayerId: string;
  resolution: "start_bidding" | "sold" | "unsold" | "withdrawn" | "reopen" | "manual_sold" | "manual_unsold";
  manualTeamId?: string;
  manualPricePaise?: number;
  reason?: string;
}) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase.rpc("finalize_auction_lot", {
    p_auction_player_id: input.auctionPlayerId,
    p_resolution: input.resolution,
    p_manual_team_id: input.manualTeamId ?? null,
    p_manual_price_paise: input.manualPricePaise ?? null,
    p_reason: input.reason ?? null,
  });

  if (error) throw new Error(error.message);
  return data;
}
