/**
 * Pure optimistic cricket scoring reducer.
 * Mirrors PostgreSQL `record_delivery_v2` rules EXACTLY so the scorer sees
 * accurate instant updates before server confirmation, while PostgreSQL remains
 * the authoritative source of truth.
 */

import type {
  DeliveryItemDTO,
  InningsScorecardDTO,
  MatchFullScorecard,
} from "@/domain/repositories/scoring.repository";
import type { DeliveryQueueRecord } from "@/lib/scoring/local-db";
import { DISMISSAL_LABELS, formatOvers, isCreditedToBowler } from "@/lib/cricket/rules";

export interface OptimisticResult {
  state: MatchFullScorecard;
  appliedCount: number;
  skippedAckedIds: string[];
  hasPendingForInnings: Record<string, number>;
}

function roundTo(val: number, decimals: number): number {
  const m = 10 ** decimals;
  return Math.round(val * m) / m;
}

function formatExtrasSummary(extras: Array<{ type: string; runs: number }>): string {
  return extras
    .map(
      (e) =>
        `${e.runs}${
          e.type === "wide"
            ? "wd"
            : e.type === "no_ball"
              ? "nb"
              : e.type === "leg_bye"
                ? "lb"
                : e.type === "bye"
                  ? "b"
                  : "pen"
        }`
    )
    .join("+");
}

function applySingleDeliveryToInnings(
  inn: InningsScorecardDTO,
  record: DeliveryQueueRecord,
  ballsPerOver: number,
  playerNameMap: Map<string, string>
): InningsScorecardDTO {
  const p = record.delivery_payload;

  const hasWide = p.extras.some((e) => e.type === "wide");
  const hasNoBall = p.extras.some((e) => e.type === "no_ball");
  const wideRuns = p.extras
    .filter((e) => e.type === "wide")
    .reduce((s, e) => s + e.runs, 0);
  const byeLegByeRuns = p.extras
    .filter((e) => e.type === "bye" || e.type === "leg_bye")
    .reduce((s, e) => s + e.runs, 0);
  const extrasTotal = p.extras.reduce((s, e) => s + e.runs, 0);

  const isLegal = !(hasWide || hasNoBall);
  const batterBallsFaced = hasWide ? 0 : 1;
  const totalRuns = p.runsOffBat + extrasTotal;

  // 0-indexed completed overs before delivery (matches Postgres record_delivery_v2)
  const overNumber = Math.floor(inn.totalLegalBalls / ballsPerOver);
  const ballInOver = isLegal
    ? (inn.totalLegalBalls % ballsPerOver) + 1
    : inn.totalLegalBalls % ballsPerOver;

  const isWicket = Boolean(p.dismissalType);
  const countsAsWicket = isWicket && p.dismissalType !== "retired_hurt";
  const creditedToBowler =
    isWicket &&
    p.dismissalType !== null &&
    isCreditedToBowler(p.dismissalType) &&
    !hasNoBall;

  const nextLegalBalls = inn.totalLegalBalls + (isLegal ? 1 : 0);
  const nextTotalRuns = inn.totalRuns + totalRuns;
  const nextTotalWickets = Math.min(10, inn.totalWickets + (countsAsWicket ? 1 : 0));
  const nextExtrasTotal = inn.extrasTotal + extrasTotal;

  // Strike rotation mirrors SQL: bat + bye/leg_bye + max(0, wide_runs - 1)
  const runsForRotation = p.runsOffBat + byeLegByeRuns + Math.max(0, wideRuns - 1);
  const strikeRotated = runsForRotation % 2 === 1;
  const overCompleted = isLegal && nextLegalBalls % ballsPerOver === 0;

  let nextStriker = strikeRotated ? p.nonStrikerId : p.strikerId;
  let nextNonStriker = strikeRotated ? p.strikerId : p.nonStrikerId;

  if (overCompleted) {
    const tmp = nextStriker;
    nextStriker = nextNonStriker;
    nextNonStriker = tmp;
  }

  // Apply explicit incoming batter replacement if provided with wicket
  // (works both mid-over AND on the last ball of an over after over-end rotation!)
  if (isWicket && p.incomingBatterId) {
    const dismissedId = p.dismissedPlayerId ?? p.strikerId;
    const replaceAsStriker = p.replaceAsStriker ?? true;
    const survivor =
      dismissedId === nextStriker ? nextNonStriker : nextStriker;
    if (replaceAsStriker) {
      nextStriker = p.incomingBatterId;
      nextNonStriker = survivor;
    } else {
      nextStriker = survivor;
      nextNonStriker = p.incomingBatterId;
    }
  }

  // Update batting rows
  const battingRows = inn.battingRows.map((b) => ({ ...b }));
  let strikerRow = battingRows.find((b) => b.playerId === p.strikerId);
  if (!strikerRow) {
    strikerRow = {
      playerId: p.strikerId,
      fullName: playerNameMap.get(p.strikerId) ?? "Batter",
      runs: 0,
      ballsFaced: 0,
      fours: 0,
      sixes: 0,
      strikeRate: 0,
      isOut: false,
      dismissalText: "not out",
    };
    battingRows.push(strikerRow);
  }
  strikerRow.runs += p.runsOffBat;
  strikerRow.ballsFaced += batterBallsFaced;
  if (p.runsOffBat === 4) strikerRow.fours += 1;
  if (p.runsOffBat === 6) strikerRow.sixes += 1;
  strikerRow.strikeRate =
    strikerRow.ballsFaced > 0
      ? roundTo((strikerRow.runs * 100) / strikerRow.ballsFaced, 2)
      : 0;

  // Ensure non-striker row exists
  if (!battingRows.some((b) => b.playerId === p.nonStrikerId)) {
    battingRows.push({
      playerId: p.nonStrikerId,
      fullName: playerNameMap.get(p.nonStrikerId) ?? "Batter",
      runs: 0,
      ballsFaced: 0,
      fours: 0,
      sixes: 0,
      strikeRate: 0,
      isOut: false,
      dismissalText: "not out",
    });
  }

  if (isWicket && p.dismissalType) {
    const dismissedId = p.dismissedPlayerId ?? p.strikerId;
    let dismissedRow = battingRows.find((b) => b.playerId === dismissedId);
    if (!dismissedRow) {
      dismissedRow = {
        playerId: dismissedId,
        fullName: playerNameMap.get(dismissedId) ?? "Batter",
        runs: 0,
        ballsFaced: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissalText: "not out",
      };
      battingRows.push(dismissedRow);
    }
    if (p.dismissalType !== "retired_hurt") {
      dismissedRow.isOut = true;
    }
    dismissedRow.dismissalText = DISMISSAL_LABELS[p.dismissalType] ?? p.dismissalType.replaceAll("_", " ");
  }

  // Update bowling rows (runs conceded excludes byes & leg-byes)
  const bowlingRows = inn.bowlingRows.map((bw) => ({ ...bw }));
  let bowlerRow = bowlingRows.find((bw) => bw.playerId === p.bowlerId);
  if (!bowlerRow) {
    bowlerRow = {
      playerId: p.bowlerId,
      fullName: playerNameMap.get(p.bowlerId) ?? "Bowler",
      oversDisplay: 0,
      legalBalls: 0,
      maidens: 0,
      runsConceded: 0,
      wickets: 0,
      wides: 0,
      noBalls: 0,
      economy: 0,
    };
    bowlingRows.push(bowlerRow);
  }
  const runsChargedToBowler = p.runsOffBat + wideRuns + p.extras
    .filter((e) => e.type === "no_ball")
    .reduce((s, e) => s + e.runs, 0);
  bowlerRow.legalBalls += isLegal ? 1 : 0;
  bowlerRow.oversDisplay = Number(formatOvers(bowlerRow.legalBalls, ballsPerOver));
  bowlerRow.runsConceded += runsChargedToBowler;
  if (creditedToBowler) bowlerRow.wickets += 1;
  if (hasWide) bowlerRow.wides += 1;
  if (hasNoBall) bowlerRow.noBalls += 1;
  bowlerRow.economy =
    bowlerRow.legalBalls > 0
      ? roundTo((bowlerRow.runsConceded * ballsPerOver) / bowlerRow.legalBalls, 2)
      : 0;

  const syntheticDelivery: DeliveryItemDTO = {
    id: `local-${record.client_event_id}`,
    clientEventId: record.client_event_id,
    pendingSyncStatus: record.sync_status,
    pendingError: record.last_error,
    sequenceNo: (inn.allDeliveries[0]?.sequenceNo ?? 0) + 1,
    overNumber,
    ballInOver,
    isLegal,
    isFreeHit: p.isFreeHit,
    runsOffBat: p.runsOffBat,
    extrasRuns: extrasTotal,
    totalRuns,
    strikerId: p.strikerId,
    strikerName: playerNameMap.get(p.strikerId) ?? "Batter",
    nonStrikerId: p.nonStrikerId,
    bowlerId: p.bowlerId,
    bowlerName: playerNameMap.get(p.bowlerId) ?? "Bowler",
    commentary: p.commentary ?? null,
    extras: p.extras,
    extrasSummary: formatExtrasSummary(p.extras),
    isWicket,
    dismissalType: p.dismissalType,
    dismissedPlayerId: isWicket ? p.dismissedPlayerId ?? p.strikerId : null,
    dismissedName: isWicket
      ? playerNameMap.get(p.dismissedPlayerId ?? p.strikerId) ?? "Batter"
      : null,
    fielderId: p.fielderId,
    fielderName: p.fielderId ? playerNameMap.get(p.fielderId) ?? "Fielder" : null,
    isVoided: false,
    scoreAfterRuns: nextTotalRuns,
    scoreAfterWickets: nextTotalWickets,
    oversAfter: formatOvers(nextLegalBalls, ballsPerOver),
  };

  return {
    ...inn,
    status: "in_progress",
    totalRuns: nextTotalRuns,
    totalWickets: nextTotalWickets,
    totalLegalBalls: nextLegalBalls,
    extrasTotal: nextExtrasTotal,
    currentStrikerId: nextStriker,
    currentNonStrikerId: nextNonStriker,
    currentBowlerId: overCompleted ? null : p.bowlerId,
    battingRows,
    bowlingRows,
    allDeliveries: [syntheticDelivery, ...inn.allDeliveries],
    lastBallWasNoBall: hasNoBall,
    fallOfWickets:
      countsAsWicket
        ? [
            ...inn.fallOfWickets,
            {
              wicketNumber: nextTotalWickets,
              runsAtFall: nextTotalRuns,
              oversDisplay: formatOvers(nextLegalBalls, ballsPerOver),
              dismissedName:
                playerNameMap.get(p.dismissedPlayerId ?? p.strikerId) ?? "Batter",
            },
          ]
        : inn.fallOfWickets,
  };
}

export function applyOptimisticDeliveries(
  confirmed: MatchFullScorecard,
  queue: DeliveryQueueRecord[]
): OptimisticResult {
  const activeQueue = queue
    .filter((r) => r.sync_status !== "SYNCED" && !r.permanent_failure)
    .sort((a, b) => a.local_sequence - b.local_sequence);

  const playerNameMap = new Map<string, string>();
  for (const p of confirmed.homeSquad) playerNameMap.set(p.playerId, p.fullName);
  for (const p of confirmed.awaySquad) playerNameMap.set(p.playerId, p.fullName);

  const skippedAckedIds: string[] = [];
  const hasPendingForInnings: Record<string, number> = {};
  let appliedCount = 0;

  const innings = confirmed.innings.map((inn) => {
    const confirmedClientIds = new Set(
      inn.allDeliveries
        .map((d) => d.clientEventId)
        .filter((id): id is string => Boolean(id))
    );

    let nextInn = inn;
    for (const rec of activeQueue) {
      if (rec.innings_id !== inn.id) continue;
      if (confirmedClientIds.has(rec.client_event_id)) {
        skippedAckedIds.push(rec.client_event_id);
        continue;
      }
      nextInn = applySingleDeliveryToInnings(
        nextInn,
        rec,
        confirmed.match.ballsPerOver || 6,
        playerNameMap
      );
      appliedCount += 1;
      hasPendingForInnings[inn.id] = (hasPendingForInnings[inn.id] ?? 0) + 1;
    }
    return nextInn;
  });

  const nextStatus =
    appliedCount > 0 &&
    (confirmed.match.status === "scheduled" ||
      confirmed.match.status === "toss_done" ||
      confirmed.match.status === "innings_break")
      ? "live"
      : confirmed.match.status;

  return {
    state: {
      ...confirmed,
      match: {
        ...confirmed.match,
        status: nextStatus,
      },
      innings,
    },
    appliedCount,
    skippedAckedIds,
    hasPendingForInnings,
  };
}
