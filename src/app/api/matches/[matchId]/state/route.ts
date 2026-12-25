import { NextResponse } from "next/server";
import { getMatchFullScorecard } from "@/domain/repositories/scoring.repository";
import { uuidSchema } from "@/domain/schemas";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ matchId: string }> }
) {
  const { matchId } = await context.params;
  if (!uuidSchema.safeParse(matchId).success) {
    return NextResponse.json({ error: "Invalid match ID." }, { status: 400 });
  }

  const state = await getMatchFullScorecard(matchId);
  if (!state) {
    return NextResponse.json({ error: "Match not found." }, { status: 404 });
  }

  return NextResponse.json(state, {
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
    },
  });
}
