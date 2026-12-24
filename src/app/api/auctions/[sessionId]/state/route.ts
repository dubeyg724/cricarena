import { NextResponse } from "next/server";
import { getLiveAuctionState } from "@/domain/repositories/live-auction.repository";
import { uuidSchema } from "@/domain/schemas";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ sessionId: string }> }
) {
  const { sessionId } = await context.params;
  if (!uuidSchema.safeParse(sessionId).success) {
    return NextResponse.json({ error: "Invalid auction session ID." }, { status: 400 });
  }

  const state = await getLiveAuctionState(sessionId);
  if (!state) {
    return NextResponse.json({ error: "Auction session not found." }, { status: 404 });
  }

  return NextResponse.json(state, {
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
    },
  });
}
