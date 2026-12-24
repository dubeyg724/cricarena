import { z } from "zod";
import { uuidSchema } from "@/domain/schemas";
import { isPlayerCode, isValidPhoneNumber } from "@/lib/phone";

export const signInSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(3, "Enter your Player ID, mobile number, or email address.")
    .max(160)
    .refine(
      (value) => value.includes("@") || isPlayerCode(value) || isValidPhoneNumber(value),
      "Enter a valid Player ID (e.g. CRIC-01024), mobile number, or email address."
    ),
  password: z.string().min(6, "Password must be at least 6 characters."),
  next: z.string().optional(),
});

export const signUpSchema = z.object({
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters.").max(120),
  phone: z
    .string()
    .trim()
    .min(1, "Mobile number is required.")
    .max(20, "Mobile number is too long.")
    .refine(isValidPhoneNumber, "Enter a valid mobile number (10-15 digits)."),
  email: z.email("Enter a valid email address.").optional().or(z.literal("")),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(128, "Password is too long."),
  avatarUrl: z.url("Enter a valid image URL.").optional().or(z.literal("")),
});

export const forgotPasswordSchema = z.object({
  email: z.email("Enter a valid email address."),
});

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2, "Full name must be at least 2 characters.").max(120),
  displayName: z.string().trim().max(60).optional().or(z.literal("")),
  phone: z
    .string()
    .trim()
    .max(20)
    .refine((val) => !val || isValidPhoneNumber(val), "Enter a valid mobile number.")
    .optional()
    .or(z.literal("")),
  city: z.string().trim().max(80).optional().or(z.literal("")),
  state: z.string().trim().max(80).optional().or(z.literal("")),
  country: z.string().trim().min(2).max(80).default("India"),
  bio: z.string().trim().max(400).optional().or(z.literal("")),
});

export const assignGlobalRoleSchema = z.object({
  userId: uuidSchema,
  roleCode: z.enum(["super_admin", "player", "public_viewer"]),
});

export const revokeGlobalRoleSchema = z.object({
  userId: uuidSchema,
  roleCode: z.enum(["super_admin", "player", "public_viewer"]),
});

export const assignTournamentRoleSchema = z.object({
  tournamentId: uuidSchema,
  userId: uuidSchema,
  roleCode: z.enum(["tournament_admin", "captain", "player", "scorer"]),
});

export const revokeTournamentRoleSchema = z.object({
  tournamentRoleId: uuidSchema,
});

export const updateUserStatusSchema = z.object({
  userId: uuidSchema,
  status: z.enum(["active", "suspended", "pending_approval", "deactivated"]),
  reason: z.string().trim().max(300).optional(),
});

export const approveAccountRequestSchema = z.object({
  requestId: uuidSchema,
});

export const rejectAccountRequestSchema = z.object({
  requestId: uuidSchema,
  reason: z
    .string()
    .trim()
    .min(3, "Provide a rejection reason (at least 3 characters).")
    .max(400, "Rejection reason is too long."),
});

export const deleteUserSchema = z.object({
  userId: uuidSchema,
  confirmed: z.literal(true, {
    message: "Please confirm permanent deletion before proceeding.",
  }),
});
