import { z } from "zod";
import { paiseSchema, positivePaiseSchema, uuidSchema } from "@/domain/schemas";

export const createTeamSchema = z.object({
  name: z.string().trim().min(2, "Team name is required.").max(100),
  shortCode: z.string().trim().min(2, "Abbreviation must be 2–6 chars.").max(6),
  logoUrl: z.url("Enter a valid logo URL.").optional().or(z.literal("")),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Enter a valid hex color.").default("#0a1628"),
  secondaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Enter a valid hex color.").default("#10b981"),
  homeCity: z.string().trim().max(80).optional().or(z.literal("")),
  ownerName: z.string().trim().max(100).optional().or(z.literal("")),
});

export const updateTeamSchema = createTeamSchema.extend({
  id: uuidSchema,
});

export const registerTeamForTournamentSchema = z.object({
  tournamentId: uuidSchema,
  teamId: uuidSchema,
  initialPursePaise: paiseSchema,
  minSquadSize: z.number().int().min(1).max(25).default(11),
  maxSquadSize: z.number().int().min(1).max(30).default(18),
}).refine((d) => d.maxSquadSize >= d.minSquadSize, {
  message: "Max squad size must be >= min squad size.",
  path: ["maxSquadSize"],
});

export const adjustTeamPurseSchema = z.object({
  tournamentTeamId: uuidSchema,
  newRemainingPursePaise: paiseSchema,
  newInitialPursePaise: paiseSchema.optional(),
  note: z.string().trim().max(300).optional().or(z.literal("")),
});

export const addSquadMemberSchema = z.object({
  tournamentId: uuidSchema,
  tournamentTeamId: uuidSchema,
  playerId: uuidSchema,
  registrationId: uuidSchema.optional().nullable(),
  squadRole: z.enum(["player", "captain", "vice_captain", "wicket_keeper"]).default("player"),
  jerseyNumber: z.number().int().min(0).max(999).nullable().optional(),
});

export const assignLeadershipSchema = z.object({
  tournamentTeamId: uuidSchema,
  captainPlayerId: uuidSchema.nullable().optional(),
  viceCaptainPlayerId: uuidSchema.nullable().optional(),
}).refine(
  (d) =>
    !(d.captainPlayerId && d.viceCaptainPlayerId && d.captainPlayerId === d.viceCaptainPlayerId),
  { message: "Captain and vice-captain must be different players." }
);

export const upsertAuctionConfigSchema = z.object({
  auctionSessionId: uuidSchema.nullable().optional(),
  tournamentId: uuidSchema,
  name: z.string().trim().min(3, "Session name is required.").max(120),
  description: z.string().trim().max(500).optional().or(z.literal("")),
  scheduledStartAt: z.string().optional().or(z.literal("")),
  initialPursePaise: paiseSchema,
  fixedBidIncrementPaise: positivePaiseSchema,
  minSquadSize: z.number().int().min(1).max(25),
  maxSquadSize: z.number().int().min(1).max(30),
  timerSeconds: z.number().int().min(5).max(300).default(60),
  antiSnipeExtendSeconds: z.number().int().min(0).max(60).default(60),
  participatingTeamIds: z.array(uuidSchema),
}).refine((d) => d.maxSquadSize >= d.minSquadSize, {
  message: "Max squad size must be >= min squad size.",
  path: ["maxSquadSize"],
});

export const addPoolPlayerSchema = z.object({
  auctionSessionId: uuidSchema,
  registrationId: uuidSchema,
  basePricePaise: paiseSchema.optional(),
  setName: z.string().trim().min(1).max(60).default("General"),
});

export const updatePoolLotSchema = z.object({
  auctionPlayerId: uuidSchema,
  basePricePaise: paiseSchema,
  setName: z.string().trim().min(1).max(60),
});

export const bulkAssignPoolPlayersSchema = z.object({
  auctionSessionId: uuidSchema,
  items: z
    .array(
      z.object({
        registrationId: uuidSchema,
        setName: z.string().trim().min(1).max(60),
        basePricePaise: paiseSchema,
      })
    )
    .min(1, "Assign at least one player to a pool.")
    .max(200),
});
