import { z } from "zod";
import { isValidPhoneNumber } from "@/lib/phone";

export const uuidSchema = z.uuid("Must be a valid UUID.");

export const paiseSchema = z
  .number()
  .int("Amount must be an integer number of paise.")
  .nonnegative("Amount cannot be negative.")
  .refine((v) => Number.isSafeInteger(v), "Amount exceeds safe integer range.");

export const positivePaiseSchema = paiseSchema.refine((v) => v > 0, "Amount must be greater than zero.");

export const TOURNAMENT_STATUS_ENUM = z.enum([
  "draft",
  "registration_open",
  "registration_closed",
  "auction_scheduled",
  "auction_live",
  "upcoming",
  "live",
  "completed",
  "archived",
  "cancelled",
]);

export const createSeasonSchema = z.object({
  name: z.string().trim().min(2, "Season name is required.").max(80),
  year: z.number().int().min(1900).max(2150),
  startDate: z.string().optional().or(z.literal("")),
  endDate: z.string().optional().or(z.literal("")),
  isActive: z.boolean().default(true),
});

export const createTournamentSchema = z.object({
  seasonId: uuidSchema.nullable().optional(),
  name: z.string().trim().min(3, "Tournament name must be at least 3 characters.").max(120),
  shortName: z.string().trim().min(2, "Short name must be at least 2 characters.").max(20),
  seasonLabel: z.string().trim().min(2, "Season label is required.").max(40),
  format: z.enum(["t10", "t20", "odi", "test", "custom"]),
  oversPerInnings: z.number().int().min(1).max(90),
  status: TOURNAMENT_STATUS_ENUM.default("draft"),
  city: z.string().trim().max(80).optional().or(z.literal("")),
  venueSummary: z.string().trim().max(160).optional().or(z.literal("")),
  description: z.string().trim().max(1000).optional().or(z.literal("")),
  startDate: z.string().optional().or(z.literal("")),
  endDate: z.string().optional().or(z.literal("")),
  isPublished: z.boolean().default(false),
});

export const updateTournamentSchema = createTournamentSchema.partial().extend({
  id: uuidSchema,
});

export const tournamentSettingsSchema = z.object({
  tournamentId: uuidSchema,
  defaultInitialPursePaise: paiseSchema,
  defaultBasePricePaise: paiseSchema,
  defaultBidIncrementPaise: positivePaiseSchema,
  minSquadSize: z.number().int().min(1).max(25),
  maxSquadSize: z.number().int().min(1).max(30),
  maxOverseasPlayers: z.number().int().min(0).max(20).nullable().optional(),
  allowSelfRegistration: z.boolean(),
  requireRegistrationApproval: z.boolean(),
  superOverEnabled: z.boolean(),
  ballsPerOver: z.number().int().min(4).max(8),
  pointsForWin: z.number().int().min(0).max(10),
  pointsForTie: z.number().int().min(0).max(10),
  pointsForNoResult: z.number().int().min(0).max(10),
  pointsForLoss: z.number().int().min(0).max(10),
}).refine((d) => d.maxSquadSize >= d.minSquadSize, {
  message: "Max squad size must be greater than or equal to min squad size.",
  path: ["maxSquadSize"],
});

export const SPECIALIZATION_ENUM = z.enum([
  "batsman",
  "bowler",
  "all_rounder",
  "wicket_keeper",
]);
export const BATTING_STYLE_ENUM = z.enum(["right_hand_bat", "left_hand_bat"]);
export const BOWLING_STYLE_ENUM = z.enum([
  "right_arm_fast",
  "right_arm_medium",
  "right_arm_off_spin",
  "right_arm_leg_spin",
  "left_arm_fast",
  "left_arm_medium",
  "left_arm_orthodox",
  "left_arm_chinaman",
  "none",
]);

export const createPlayerSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required.").max(120),
  primaryEmail: z.email("Enter a valid email address.").optional().or(z.literal("")),
  primaryPhone: z
    .string()
    .trim()
    .max(20)
    .refine((val) => !val || isValidPhoneNumber(val), "Enter a valid mobile number.")
    .optional()
    .or(z.literal("")),
  dateOfBirth: z.string().optional().or(z.literal("")),
  specialization: SPECIALIZATION_ENUM,
  battingStyle: BATTING_STYLE_ENUM,
  bowlingStyle: BOWLING_STYLE_ENUM,
  jerseyNumber: z.number().int().min(0).max(999).nullable().optional(),
  city: z.string().trim().max(80).optional().or(z.literal("")),
  state: z.string().trim().max(80).optional().or(z.literal("")),
  country: z.string().trim().min(2).max(80).default("India"),
  isOverseas: z.boolean().default(false),
  avatarUrl: z.url("Enter a valid photo URL.").optional().or(z.literal("")),
  bio: z.string().trim().max(500).optional().or(z.literal("")),
  defaultBasePricePaise: paiseSchema.default(10_000_000),
  linkToCurrentUser: z.boolean().optional(),
});

export const updatePlayerSchema = createPlayerSchema.extend({
  playerId: uuidSchema,
});

export const bulkPlayerRowSchema = z.object({
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters.").max(120),
  primaryPhone: z
    .string()
    .trim()
    .max(20)
    .refine((val) => !val || isValidPhoneNumber(val), "Enter a valid mobile number.")
    .optional()
    .or(z.literal("")),
  primaryEmail: z.email("Enter a valid email address.").optional().or(z.literal("")),
  specialization: SPECIALIZATION_ENUM.default("all_rounder"),
  battingStyle: BATTING_STYLE_ENUM.default("right_hand_bat"),
  bowlingStyle: BOWLING_STYLE_ENUM.default("none"),
  city: z.string().trim().max(80).optional().or(z.literal("")),
  defaultBasePricePaise: paiseSchema.default(10_000_000),
});

export const bulkCreatePlayersSchema = z.object({
  rows: z
    .array(bulkPlayerRowSchema)
    .min(1, "Add at least one player row.")
    .max(200, "Maximum 200 players can be imported at once."),
});

export const tournamentRegistrationSchema = z.object({
  tournamentId: uuidSchema,
  playerId: uuidSchema,
  source: z.enum(["self", "admin", "import"]).default("self"),
  requestedBasePricePaise: paiseSchema.optional(),
  notes: z.string().trim().max(500).optional().or(z.literal("")),
});

export const bulkTournamentRegistrationSchema = z.object({
  tournamentId: uuidSchema,
  playerIds: z
    .array(uuidSchema)
    .min(1, "Select at least one player.")
    .max(200, "Select up to 200 players at once."),
});

export const reviewRegistrationSchema = z.object({
  registrationId: uuidSchema,
  status: z.enum(["approved", "rejected", "withdrawn"]),
  approvedBasePricePaise: paiseSchema.optional(),
  rejectionReason: z.string().trim().max(500).optional().or(z.literal("")),
});

export const withdrawRegistrationSchema = z.object({
  registrationId: uuidSchema,
  reason: z.string().trim().max(300).optional().or(z.literal("")),
});

export const auctionSettingsSchema = z.object({
  auctionSessionId: uuidSchema,
  initialPursePaise: paiseSchema,
  fixedBidIncrementPaise: positivePaiseSchema,
  minSquadSize: z.number().int().min(1).max(25),
  maxSquadSize: z.number().int().min(1).max(30),
  timerSeconds: z.number().int().min(5).max(300),
  antiSnipeExtendSeconds: z.number().int().min(0).max(60),
  participatingTeamIds: z.array(uuidSchema),
}).refine((data) => data.maxSquadSize >= data.minSquadSize, {
  message: "Max squad size must be greater than or equal to min squad size.",
  path: ["maxSquadSize"],
});

export const placeBidSchema = z.object({
  auctionPlayerId: uuidSchema,
  tournamentTeamId: uuidSchema,
  amountPaise: positivePaiseSchema,
  expectedSequence: z.number().int().nonnegative().optional(),
});

export const recordDeliverySchema = z.object({
  matchInningsId: uuidSchema,
  bowlerId: uuidSchema,
  strikerId: uuidSchema,
  nonStrikerId: uuidSchema,
  runsOffBat: z.number().int().min(0).max(7).default(0),
  extraType: z.enum(["wide", "no_ball", "bye", "leg_bye", "penalty"]).nullable().optional(),
  extraRuns: z.number().int().min(0).max(7).default(0),
  dismissalType: z
    .enum([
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
    ])
    .nullable()
    .optional(),
  dismissedPlayerId: uuidSchema.nullable().optional(),
  fielderId: uuidSchema.nullable().optional(),
  commentary: z.string().trim().max(300).optional(),
  isFreeHit: z.boolean().default(false),
});

export const correctDeliverySchema = z.object({
  deliveryId: uuidSchema,
  reason: z.string().trim().min(5, "Audit correction reason must be at least 5 characters.").max(500),
  runsOffBat: z.number().int().min(0).max(7),
  extraType: z.enum(["wide", "no_ball", "bye", "leg_bye", "penalty"]).nullable().optional(),
  extraRuns: z.number().int().min(0).max(7).default(0),
  dismissalType: z
    .enum([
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
    ])
    .nullable()
    .optional(),
  dismissedPlayerId: uuidSchema.nullable().optional(),
  fielderId: uuidSchema.nullable().optional(),
});
