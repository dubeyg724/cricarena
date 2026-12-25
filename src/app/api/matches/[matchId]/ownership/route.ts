import { NextResponse } from "next/server";
import { z } from "zod";
import { uuidSchema } from "@/domain/schemas";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getErrorMessage } from "@/lib/utils";

export const dynamic = "force-dynamic";

const ownershipBodySchema = z.object({
  action: z.enum(["acquire", "release"]),
  matchInningsId: uuidSchema,
  deviceId: z.string().trim().min(4).max(120),
  forceTransfer: z.boolean().optional().default(false),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ matchId: string }> }
) {
  const { matchId } = await context.params;
  if (!uuidSchema.safeParse(matchId).success) {
    return NextResponse.json({ ok: false, error: "Invalid match ID." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = ownershipBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid ownership request." },
      { status: 400 }
    );
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: "Supabase not configured." }, { status: 500 });
  }

  try {
    if (parsed.data.action === "acquire") {
      const { data, error } = await supabase.rpc("acquire_scoring_ownership", {
        p_match_innings_id: parsed.data.matchInningsId,
        p_device_id: parsed.data.deviceId,
        p_force_transfer: parsed.data.forceTransfer,
      });

      // Graceful fallback if migration 00019 isn't applied yet
      if (error) {
        if (error.message.includes("acquire_scoring_ownership") && error.message.includes("schema cache")) {
          return NextResponse.json({
            ok: true,
            acquired: true,
            owner_name: "Local (lease migration pending)",
            owner_device_id: parsed.data.deviceId,
          });
        }
        return NextResponse.json({ ok: false, error: getErrorMessage(error) }, { status: 403 });
      }

      return NextResponse.json({ ok: true, ...(data as Record<string, unknown>) });
    } else {
      const { data, error } = await supabase.rpc("release_scoring_ownership", {
        p_match_innings_id: parsed.data.matchInningsId,
        p_device_id: parsed.data.deviceId,
      });
      if (error) {
        if (error.message.includes("release_scoring_ownership") && error.message.includes("schema cache")) {
          return NextResponse.json({ ok: true, released: true });
        }
        return NextResponse.json({ ok: false, error: getErrorMessage(error) }, { status: 403 });
      }
      return NextResponse.json({ ok: true, ...(data as Record<string, unknown>) });
    }
  } catch (error) {
    return NextResponse.json({ ok: false, error: getErrorMessage(error) }, { status: 500 });
  }
}
