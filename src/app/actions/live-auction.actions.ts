"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { placeBidSchema, uuidSchema } from "@/domain/schemas";
import {
  finalizeAuctionLot,
  placeAuctionBid,
} from "@/domain/repositories/auctions.repository";
import { controlAuctionSession } from "@/domain/repositories/live-auction.repository";
import type { ActionResult } from "@/domain/types/database";
import { getErrorMessage } from "@/lib/utils";

const sessionControlSchema = z.object({
  sessionId: uuidSchema,
  action: z.enum(["start", "pause", "resume", "complete"]),
});

const finalizeLotSchema = z.object({
  sessionId: uuidSchema,
  auctionPlayerId: uuidSchema,
  resolution: z.enum([
    "start_bidding",
    "sold",
    "unsold",
    "withdrawn",
    "cancel",
    "reopen",
    "manual_sold",
    "manual_unsold",
  ]),
  manualTeamId: uuidSchema.optional(),
  manualPricePaise: z.number().int().nonnegative().optional(),
  reason: z.string().trim().max(400).optional(),
});

export async function controlAuctionSessionAction(input: unknown): Promise<ActionResult> {
  const parsed = sessionControlSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid session action." };
  }
  try {
    await controlAuctionSession(parsed.data.sessionId, parsed.data.action);
    revalidatePath(`/auctions/${parsed.data.sessionId}`);
    revalidatePath("/auctions");
    return { success: true };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}

export async function finalizeLotAction(input: unknown): Promise<ActionResult> {
  const parsed = finalizeLotSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid lot action." };
  }
  try {
    await finalizeAuctionLot({
      auctionPlayerId: parsed.data.auctionPlayerId,
      resolution: parsed.data.resolution === "cancel" ? "withdrawn" : parsed.data.resolution,
      manualTeamId: parsed.data.manualTeamId,
      manualPricePaise: parsed.data.manualPricePaise,
      reason: parsed.data.reason,
    });
    revalidatePath(`/auctions/${parsed.data.sessionId}`);
    revalidatePath("/teams");
    return { success: true };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}

export async function placeLiveBidAction(
  sessionId: string,
  input: unknown
): Promise<ActionResult> {
  const parsed = placeBidSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid bid." };
  }
  try {
    await placeAuctionBid(parsed.data);
    revalidatePath(`/auctions/${sessionId}`);
    return { success: true };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}
