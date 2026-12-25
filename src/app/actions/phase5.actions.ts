"use server";

import { revalidatePath } from "next/cache";
import {
  completeMatchSchema,
  correctDeliverySchema,
  createMatchSchema,
  penaltyRunsSchema,
  recordDeliveryV2Schema,
  recordTossSchema,
  setCreaseSchema,
  undoDeliverySchema,
} from "@/domain/schemas/phase5";
import { correctDelivery } from "@/domain/repositories/matches.repository";
import {
  completeMatch,
  createMatch,
  endMatchInnings,
  recordDeliveryV2,
  recordMatchToss,
  recordPenaltyRuns,
  setInningsCreasePlayers,
  undoLastDelivery,
} from "@/domain/repositories/scoring.repository";
import type { ActionResult } from "@/domain/types/database";
import { assertSuperAdminAction } from "@/lib/auth/session";
import { getErrorMessage } from "@/lib/utils";

export async function createMatchAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = createMatchSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid match." };
  try {
    await assertSuperAdminAction();
    const match = await createMatch({
      ...parsed.data,
      title: parsed.data.title || undefined,
      venue: parsed.data.venue || undefined,
      city: parsed.data.city || undefined,
      scheduledAt: parsed.data.scheduledAt || undefined,
      umpire1: parsed.data.umpire1 || undefined,
      umpire2: parsed.data.umpire2 || undefined,
      thirdUmpire: parsed.data.thirdUmpire || undefined,
      matchReferee: parsed.data.matchReferee || undefined,
    });
    revalidatePath("/matches");
    revalidatePath("/");
    return { success: true, data: { id: (match as { id: string }).id } };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}

export async function recordTossAction(input: unknown): Promise<ActionResult> {
  const parsed = recordTossSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid toss." };
  try {
    await recordMatchToss(parsed.data);
    revalidatePath(`/matches/${parsed.data.matchId}`);
    return { success: true };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}

export async function setCreaseAction(input: unknown): Promise<ActionResult> {
  const parsed = setCreaseSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid players." };
  try {
    await setInningsCreasePlayers(parsed.data);
    revalidatePath(`/matches/${parsed.data.matchId}`);
    return { success: true };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}

export async function recordDeliveryV2Action(input: unknown): Promise<ActionResult> {
  const parsed = recordDeliveryV2Schema.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid delivery." };
  try {
    await recordDeliveryV2({
      ...parsed.data,
      commentary: parsed.data.commentary || undefined,
    });
    revalidatePath(`/matches/${parsed.data.matchId}`);
    revalidatePath("/stats");
    return { success: true };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}

export async function undoLastDeliveryAction(input: unknown): Promise<ActionResult> {
  const parsed = undoDeliverySchema.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid undo." };
  try {
    await undoLastDelivery(parsed.data.matchInningsId, parsed.data.reason);
    revalidatePath(`/matches/${parsed.data.matchId}`);
    revalidatePath("/stats");
    return { success: true };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}

export async function recordPenaltyRunsAction(input: unknown): Promise<ActionResult> {
  const parsed = penaltyRunsSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid penalty." };
  try {
    await recordPenaltyRuns(parsed.data.matchInningsId, parsed.data.runs, parsed.data.reason);
    revalidatePath(`/matches/${parsed.data.matchId}`);
    return { success: true };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}

export async function endInningsAction(matchId: string, matchInningsId: string): Promise<ActionResult> {
  try {
    await endMatchInnings(matchInningsId);
    revalidatePath(`/matches/${matchId}`);
    return { success: true };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}

export async function completeMatchAction(input: unknown): Promise<ActionResult> {
  const parsed = completeMatchSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid completion." };
  try {
    await completeMatch(parsed.data);
    revalidatePath(`/matches/${parsed.data.matchId}`);
    revalidatePath("/matches");
    revalidatePath("/stats");
    return { success: true };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}

export async function correctDeliveryAction(input: unknown): Promise<ActionResult> {
  const parsed = correctDeliverySchema.safeParse(input);
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid delivery correction." };
  try {
    await correctDelivery({
      deliveryId: parsed.data.deliveryId,
      reason: parsed.data.reason,
      runsOffBat: parsed.data.runsOffBat,
      extraType: parsed.data.extraType ?? null,
      extraRuns: parsed.data.extraRuns,
      dismissalType: parsed.data.dismissalType ?? null,
      dismissedPlayerId: parsed.data.dismissedPlayerId ?? null,
      fielderId: parsed.data.fielderId ?? null,
    });
    revalidatePath(`/matches/${parsed.data.matchId}`);
    revalidatePath("/stats");
    return { success: true };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}
