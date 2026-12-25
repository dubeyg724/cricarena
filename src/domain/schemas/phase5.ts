import { z } from "zod";
import { uuidSchema } from "@/domain/schemas";

export const createMatchSchema = z.object({
  tournamentId: uuidSchema,
  matchNumber: z.number().int().positive(),
  stage: z.enum([
    "league",
    "qualifier_1",
    "eliminator",
    "qualifier_2",
    "quarter_final",
    "semi_final",
    "final",
    "exhibition",
  ]).default("league"),
  title: z.string().trim().max(140).optional().or(z.literal("")),
  homeTeamId: uuidSchema,
  awayTeamId: uuidSchema,
  venue: z.string().trim().max(120).optional().or(z.literal("")),
  city: z.string().trim().max(80).optional().or(z.literal("")),
  scheduledAt: z.string().optional().or(z.literal("")),
  oversPerInnings: z.number().int().min(1).max(90).default(20),
  ballsPerOver: z.number().int().min(4).max(8).default(6),
  superOverEnabled: z.boolean().default(true),
  umpire1: z.string().trim().max(80).optional().or(z.literal("")),
  umpire2: z.string().trim().max(80).optional().or(z.literal("")),
  thirdUmpire: z.string().trim().max(80).optional().or(z.literal("")),
  matchReferee: z.string().trim().max(80).optional().or(z.literal("")),
}).refine((d) => d.homeTeamId !== d.awayTeamId, {
  message: "Home team and away team must be different.",
  path: ["awayTeamId"],
});

export const recordTossSchema = z.object({
  matchId: uuidSchema,
  tossWinnerTeamId: uuidSchema,
  tossDecision: z.enum(["bat", "bowl"]),
});

export const setCreaseSchema = z.object({
  matchId: uuidSchema,
  matchInningsId: uuidSchema,
  strikerId: uuidSchema,
  nonStrikerId: uuidSchema,
  bowlerId: uuidSchema,
}).refine((d) => d.strikerId !== d.nonStrikerId, {
  message: "Striker and non-striker must be different players.",
});

export const extraItemSchema = z.object({
  type: z.enum(["wide", "no_ball", "bye", "leg_bye", "penalty"]),
  runs: z.number().int().positive().max(7),
});

export const DISMISSAL_ENUM = z.enum([
  "bowled",
  "caught",
  "caught_and_bowled",
  "lbw",
  "run_out",
  "stumped",
  "hit_wicket",
  "retired_hurt",
  "retired_out",
  "obstructing_field",
  "timed_out",
  "hit_ball_twice",
]);

export const recordDeliveryV2Schema = z.object({
  matchId: uuidSchema,
  matchInningsId: uuidSchema,
  bowlerId: uuidSchema,
  strikerId: uuidSchema,
  nonStrikerId: uuidSchema,
  runsOffBat: z.number().int().min(0).max(7).default(0),
  extras: z.array(extraItemSchema).default([]),
  dismissalType: DISMISSAL_ENUM.nullable().optional(),
  dismissedPlayerId: uuidSchema.nullable().optional(),
  fielderId: uuidSchema.nullable().optional(),
  assistFielderId: uuidSchema.nullable().optional(),
  commentary: z.string().trim().max(300).optional().or(z.literal("")),
  isFreeHit: z.boolean().default(false),
  clientEventId: uuidSchema.optional(),
  deviceId: z.string().trim().min(4).max(120).optional(),
});

export const undoDeliverySchema = z.object({
  matchId: uuidSchema,
  matchInningsId: uuidSchema,
  reason: z.string().trim().max(300).optional(),
});

export const penaltyRunsSchema = z.object({
  matchId: uuidSchema,
  matchInningsId: uuidSchema,
  runs: z.number().int().positive().max(25),
  reason: z.string().trim().min(3, "Reason is required for penalty runs.").max(300),
});

export const completeMatchSchema = z.object({
  matchId: uuidSchema,
  status: z.enum(["completed", "tied", "no_result", "abandoned"]),
  winnerTeamId: uuidSchema.nullable().optional(),
  resultSummary: z.string().trim().min(3).max(200),
  winMarginRuns: z.number().int().nonnegative().nullable().optional(),
  winMarginWickets: z.number().int().min(0).max(10).nullable().optional(),
});

export const correctDeliverySchema = z.object({
  matchId: uuidSchema,
  deliveryId: uuidSchema,
  reason: z.string().trim().min(3, "Correction reason is required.").max(300),
  runsOffBat: z.number().int().min(0).max(7),
  extraType: z.enum(["wide", "no_ball", "bye", "leg_bye", "penalty"]).nullable().optional(),
  extraRuns: z.number().int().min(0).max(7).default(0),
  dismissalType: DISMISSAL_ENUM.nullable().optional(),
  dismissedPlayerId: uuidSchema.nullable().optional(),
  fielderId: uuidSchema.nullable().optional(),
});
