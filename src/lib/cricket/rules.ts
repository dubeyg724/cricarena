import type { DismissalType, ExtraType } from "@/domain/types/database";

const BOWLER_CREDITED_DISMISSALS = new Set<DismissalType>([
  "bowled",
  "caught",
  "caught_and_bowled",
  "lbw",
  "stumped",
  "hit_wicket",
]);

export function isLegalDelivery(extraType: ExtraType | null | undefined): boolean {
  return extraType !== "wide" && extraType !== "no_ball";
}

export function isCreditedToBowler(dismissalType: DismissalType): boolean {
  return BOWLER_CREDITED_DISMISSALS.has(dismissalType);
}

export function isBallFacedByBatter(extraType: ExtraType | null | undefined): boolean {
  return extraType !== "wide";
}

export function formatOvers(legalBalls: number, ballsPerOver = 6): string {
  if (legalBalls <= 0) return "0.0";
  const completed = Math.floor(legalBalls / ballsPerOver);
  const remainder = legalBalls % ballsPerOver;
  return `${completed}.${remainder}`;
}

export function calculateRunRate(runs: number, legalBalls: number, ballsPerOver = 6): string {
  if (legalBalls <= 0) return "0.00";
  const overs = legalBalls / ballsPerOver;
  return (runs / overs).toFixed(2);
}

export function calculateStrikeRate(runs: number, ballsFaced: number): string {
  if (ballsFaced <= 0) return "0.00";
  return ((runs * 100) / ballsFaced).toFixed(2);
}

export function calculateNetRunRate(params: {
  runsScored: number;
  ballsFaced: number;
  runsConceded: number;
  ballsBowled: number;
  ballsPerOver?: number;
}): number {
  const bpo = params.ballsPerOver ?? 6;
  if (params.ballsFaced <= 0 || params.ballsBowled <= 0) return 0;
  const forRate = (params.runsScored * bpo) / params.ballsFaced;
  const againstRate = (params.runsConceded * bpo) / params.ballsBowled;
  return Number((forRate - againstRate).toFixed(4));
}

export function formatBestBowling(wickets: number, runsConceded: number): string {
  if (wickets <= 0 && runsConceded <= 0) return "—";
  return `${wickets}/${runsConceded}`;
}

export function shouldRotateStrike(params: {
  runsOffBat: number;
  extraType: ExtraType | null;
  extraRuns: number;
}): boolean {
  const { runsOffBat, extraType, extraRuns } = params;
  if (extraType === "bye" || extraType === "leg_bye") return extraRuns % 2 === 1;
  if (extraType === "wide") return Math.max(0, extraRuns - 1) % 2 === 1;
  if (extraType === "no_ball") return (runsOffBat + Math.max(0, extraRuns - 1)) % 2 === 1;
  return runsOffBat % 2 === 1;
}

export const DISMISSAL_LABELS: Record<DismissalType, string> = {
  bowled: "Bowled",
  caught: "Caught",
  caught_and_bowled: "Caught & Bowled",
  lbw: "LBW",
  run_out: "Run Out",
  stumped: "Stumped",
  hit_wicket: "Hit Wicket",
  retired_hurt: "Retired Hurt",
  retired_out: "Retired Out",
  obstructing_field: "Obstructing Field",
  timed_out: "Timed Out",
  hit_ball_twice: "Hit Ball Twice",
};
