import { NextResponse } from "next/server";
import { recordDeliveryV2Schema } from "@/domain/schemas/phase5";
import { uuidSchema } from "@/domain/schemas";
import {
  getMatchFullScorecard,
  recordDeliveryV2,
  setInningsCreasePlayers,
} from "@/domain/repositories/scoring.repository";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getErrorMessage } from "@/lib/utils";
import { z } from "zod";

export const dynamic = "force-dynamic";

const postDeliveryBodySchema = recordDeliveryV2Schema.extend({
  clientEventId: uuidSchema,
  deviceId: z.string().trim().min(4).max(120).optional(),
  incomingBatterId: uuidSchema.nullable().optional(),
  replaceAsStriker: z.boolean().optional(),
});

function classifyErrorStatus(msg: string): { status: number; permanent: boolean; code: string } {
  if (msg.includes("SCORING_LOCKED")) {
    return { status: 409, permanent: false, code: "SCORING_LOCKED" };
  }
  if (msg.toLowerCase().includes("unauthorized") || msg.toLowerCase().includes("authentication required")) {
    return { status: 403, permanent: true, code: "UNAUTHORIZED" };
  }
  if (
    msg.includes("Law violation") ||
    msg.includes("Free hit rule") ||
    msg.includes("Invalid delivery") ||
    msg.includes("innings is already completed") ||
    msg.includes("distinct players") ||
    msg.includes("cannot be negative") ||
    msg.includes("must be positive") ||
    msg.includes("not found")
  ) {
    return { status: 422, permanent: true, code: "VALIDATION_ERROR" };
  }
  return { status: 503, permanent: false, code: "TRANSIENT_ERROR" };
}

export async function POST(
  request: Request,
  context: { params: Promise<{ matchId: string }> }
) {
  const { matchId } = await context.params;
  if (!uuidSchema.safeParse(matchId).success) {
    return NextResponse.json(
      { ok: false, error: "Invalid match ID.", permanent: true, code: "INVALID_MATCH" },
      { status: 400 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload.", permanent: true, code: "INVALID_JSON" },
      { status: 400 }
    );
  }

  const parsed = postDeliveryBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid delivery data.",
        permanent: true,
        code: "VALIDATION_ERROR",
      },
      { status: 422 }
    );
  }

  const d = parsed.data;
  if (d.matchId !== matchId) {
    return NextResponse.json(
      { ok: false, error: "Match ID mismatch.", permanent: true, code: "MISMATCH" },
      { status: 400 }
    );
  }

  try {
    // Check if migration 00019's client_event_id already exists before calling RPC
    const supabase = await createServerSupabaseClient();
    let alreadyProcessed = false;
    if (supabase) {
      const existingCheck = await supabase
        .from("deliveries")
        .select("id, sequence_no, over_number, ball_in_over, total_runs")
        .eq("client_event_id", d.clientEventId)
        .maybeSingle();

      if (!existingCheck.error && existingCheck.data) {
        alreadyProcessed = true;
        const state = await getMatchFullScorecard(matchId);
        return NextResponse.json(
          {
            ok: true,
            acknowledgement: {
              deliveryId: existingCheck.data.id,
              clientEventId: d.clientEventId,
              sequenceNo: existingCheck.data.sequence_no,
              overNumber: existingCheck.data.over_number,
              ballInOver: existingCheck.data.ball_in_over,
              totalRuns: existingCheck.data.total_runs,
              alreadyProcessed: true,
              acknowledgedAt: new Date().toISOString(),
            },
            state,
          },
          { headers: { "Cache-Control": "no-store" } }
        );
      }
    }

    const row = (await recordDeliveryV2({
      matchInningsId: d.matchInningsId,
      bowlerId: d.bowlerId,
      strikerId: d.strikerId,
      nonStrikerId: d.nonStrikerId,
      runsOffBat: d.runsOffBat,
      extras: d.extras,
      dismissalType: d.dismissalType ?? null,
      dismissedPlayerId: d.dismissedPlayerId ?? null,
      fielderId: d.fielderId ?? null,
      assistFielderId: d.assistFielderId ?? null,
      commentary: d.commentary || undefined,
      isFreeHit: d.isFreeHit,
      clientEventId: d.clientEventId,
      deviceId: d.deviceId,
    })) as {
      id: string;
      sequence_no: number;
      over_number: number;
      ball_in_over: number;
      total_runs: number;
    };

    // If a wicket included an incoming batter and the over didn't end, set crease atomically
    if (d.dismissalType && d.incomingBatterId && supabase && !alreadyProcessed) {
      const innCheck = await supabase
        .from("match_innings")
        .select("current_striker_id, current_non_striker_id, current_bowler_id")
        .eq("id", d.matchInningsId)
        .maybeSingle();

      const freshBowler = innCheck.data?.current_bowler_id;
      const baseStriker = innCheck.data?.current_striker_id ?? d.strikerId;
      const baseNonStriker = innCheck.data?.current_non_striker_id ?? d.nonStrikerId;
      const dismissedId = d.dismissedPlayerId ?? d.strikerId;

      if (freshBowler) {
        const replaceAsStriker = d.replaceAsStriker ?? true;
        const nextStriker = replaceAsStriker
          ? d.incomingBatterId
          : dismissedId === baseStriker
            ? baseNonStriker
            : baseStriker;
        const nextNonStriker = replaceAsStriker
          ? dismissedId === baseNonStriker
            ? baseStriker
            : baseNonStriker
          : d.incomingBatterId;
        if (nextStriker && nextNonStriker && nextStriker !== nextNonStriker) {
          await setInningsCreasePlayers({
            matchInningsId: d.matchInningsId,
            strikerId: nextStriker,
            nonStrikerId: nextNonStriker,
            bowlerId: freshBowler,
          });
        }
      }
    }

    const state = await getMatchFullScorecard(matchId);

    return NextResponse.json(
      {
        ok: true,
        acknowledgement: {
          deliveryId: row.id,
          clientEventId: d.clientEventId,
          sequenceNo: row.sequence_no,
          overNumber: row.over_number,
          ballInOver: row.ball_in_over,
          totalRuns: row.total_runs,
          alreadyProcessed,
          acknowledgedAt: new Date().toISOString(),
        },
        state,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const msg = getErrorMessage(error);
    const classified = classifyErrorStatus(msg);
    return NextResponse.json(
      {
        ok: false,
        error: msg,
        permanent: classified.permanent,
        code: classified.code,
      },
      { status: classified.status, headers: { "Cache-Control": "no-store" } }
    );
  }
}
