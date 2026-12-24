"use server";

import { revalidatePath } from "next/cache";
import {
  createTournamentSchema,
  placeBidSchema,
  reviewRegistrationSchema,
  recordDeliverySchema,
  correctDeliverySchema,
} from "@/domain/schemas";
import { createTournament } from "@/domain/repositories/tournaments.repository";
import { assertSuperAdminAction } from "@/lib/auth/session";
import { reviewRegistration } from "@/domain/repositories/players.repository";
import { placeAuctionBid } from "@/domain/repositories/auctions.repository";
import { recordDelivery, correctDelivery } from "@/domain/repositories/matches.repository";
import type { ActionResult, Tournament, TournamentRegistration } from "@/domain/types/database";
import { getErrorMessage } from "@/lib/utils";

export async function createTournamentAction(input: unknown): Promise<ActionResult<Tournament>> {
  const parsed = createTournamentSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid tournament input." };
  }
  try {
    await assertSuperAdminAction();
    const tournament = await createTournament(parsed.data);
    revalidatePath("/tournaments");
    revalidatePath("/");
    return { success: true, data: tournament };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}

export async function reviewRegistrationAction(
  input: unknown
): Promise<ActionResult<TournamentRegistration>> {
  const parsed = reviewRegistrationSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid review input." };
  }
  try {
    const updated = await reviewRegistration(parsed.data);
    revalidatePath("/tournaments");
    revalidatePath("/players");
    revalidatePath("/");
    return { success: true, data: updated };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}

export async function placeBidAction(input: unknown): Promise<ActionResult<unknown>> {
  const parsed = placeBidSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid bid payload." };
  }
  try {
    const bid = await placeAuctionBid(parsed.data);
    revalidatePath("/auctions");
    return { success: true, data: bid };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}

export async function recordDeliveryAction(input: unknown): Promise<ActionResult<unknown>> {
  const parsed = recordDeliverySchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid delivery payload." };
  }
  try {
    const delivery = await recordDelivery(parsed.data);
    revalidatePath("/matches");
    revalidatePath("/stats");
    return { success: true, data: delivery };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}

export async function correctDeliveryAction(input: unknown): Promise<ActionResult<unknown>> {
  const parsed = correctDeliverySchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid correction payload." };
  }
  try {
    const delivery = await correctDelivery(parsed.data);
    revalidatePath("/matches");
    revalidatePath("/stats");
    return { success: true, data: delivery };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}
