"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { placeBidSchema, uuidSchema } from "@/domain/schemas";
import {
  finalizeAuctionLot,
  placeAuctionBid,
} from "@/domain/repositories/auctions.repository";
import {
  controlAuctionSession,
  getLiveAuctionState,
} from "@/domain/repositories/live-auction.repository";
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

const startPoolSchema = z.object({
  sessionId: uuidSchema,
  setName: z.string().trim().min(1).max(60),
});

export async function startAuctionPoolAction(
  input: unknown
): Promise<ActionResult<{ sessionId: string; startedLotId: string | null; setName: string; alreadyBidding?: boolean; note?: string }>> {
  const parsed = startPoolSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid pool selection." };
  }
  const { sessionId, setName } = parsed.data;
  try {
    const state = await getLiveAuctionState(sessionId);
    if (!state) {
      return { success: false, error: "Auction session not found." };
    }

    if (state.session.status === "completed") {
      return { success: false, error: "This auction session is already completed." };
    }

    if (state.session.status === "draft" || state.session.status === "scheduled") {
      await controlAuctionSession(sessionId, "start");
    } else if (state.session.status === "paused") {
      await controlAuctionSession(sessionId, "resume");
    }

    // If a lot is already actively bidding, avoid throwing — jump straight to the room
    const activeBidding = state.lots.find((l) => l.status === "bidding");
    if (activeBidding) {
      revalidatePath(`/auctions/${sessionId}`);
      revalidatePath("/auctions");
      return {
        success: true,
        data: {
          sessionId,
          startedLotId: activeBidding.id,
          setName,
          alreadyBidding: true,
          note: `${activeBidding.fullName} (${activeBidding.setName}) is already live on the block.`,
        },
      };
    }

    const poolMatches = state.lots.filter(
      (l) => setName === "__ALL__" || l.setName.toLowerCase() === setName.toLowerCase()
    );
    const nextLot =
      poolMatches.find((l) => l.status === "pending") ??
      poolMatches.find((l) => l.status === "unsold") ??
      null;

    if (!nextLot) {
      revalidatePath(`/auctions/${sessionId}`);
      revalidatePath("/auctions");
      return {
        success: false,
        error: `No pending or unsold players left in ${setName === "__ALL__" ? "this auction" : setName}.`,
      };
    }

    await finalizeAuctionLot({
      auctionPlayerId: nextLot.id,
      resolution: "start_bidding",
    });

    revalidatePath(`/auctions/${sessionId}`);
    revalidatePath("/auctions");
    return {
      success: true,
      data: {
        sessionId,
        startedLotId: nextLot.id,
        setName: nextLot.setName,
      },
    };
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
