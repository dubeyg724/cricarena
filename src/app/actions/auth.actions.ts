"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { isSafeRedirectPath } from "@/lib/auth/rbac";
import {
  buildPhoneAuthEmail,
  normalizeOptionalEmail,
  normalizePhoneNumber,
} from "@/lib/phone";
import {
  assignGlobalRoleSchema,
  assignTournamentRoleSchema,
  forgotPasswordSchema,
  revokeGlobalRoleSchema,
  revokeTournamentRoleSchema,
  signInSchema,
  signUpSchema,
  updateProfileSchema,
  updateUserStatusSchema,
} from "@/domain/schemas/auth";
import {
  assignGlobalRole,
  assignTournamentRole,
  revokeGlobalRole,
  revokeTournamentRole,
  updateUserAccountStatus,
} from "@/domain/repositories/users.repository";
import type { AccountStatus, ActionResult } from "@/domain/types/database";
import { getErrorMessage } from "@/lib/utils";

function statusBlockedMessage(status: AccountStatus): string {
  if (status === "pending_approval") {
    return "Your account is awaiting Super Admin approval. You will be able to sign in once approved.";
  }
  if (status === "suspended") {
    return "Your account has been suspended. Please contact an administrator.";
  }
  return "Your account has been rejected or deactivated. Please contact an administrator.";
}

function friendlyContactUniqueError(error: unknown, fallback: string): string {
  const msg = getErrorMessage(error);
  const lower = msg.toLowerCase();
  if (lower.includes("phone")) {
    return "This phone number is already registered.";
  }
  if (lower.includes("email")) {
    return "This email address is already registered.";
  }
  if (lower.includes("already been registered") || lower.includes("duplicate key")) {
    return "This phone number or email address is already registered.";
  }
  return fallback;
}

export async function signInAction(input: unknown): Promise<ActionResult<{ redirectTo: string }>> {
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid credentials." };
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return { success: false, error: "Supabase is not configured yet. Set .env.local values first." };
  }

  const rawIdentifier = parsed.data.identifier.trim();
  const isEmail = rawIdentifier.includes("@");
  const normalizedEmail = isEmail ? normalizeOptionalEmail(rawIdentifier) : null;
  const normalizedPhone = !isEmail ? normalizePhoneNumber(rawIdentifier) : null;

  let adminSupabase;
  try {
    adminSupabase = createAdminSupabaseClient();
  } catch (err) {
    return { success: false, error: getErrorMessage(err) };
  }

  let userQuery = adminSupabase.from("users").select("id, status, email, phone");
  if (isEmail && normalizedEmail) {
    userQuery = userQuery.eq("email", normalizedEmail);
  } else if (normalizedPhone) {
    userQuery = userQuery.eq("phone", normalizedPhone);
  } else {
    return { success: false, error: "Enter a valid mobile number or email address." };
  }

  const { data: userRow, error: lookupError } = await userQuery.maybeSingle();
  if (lookupError || !userRow) {
    return { success: false, error: "Invalid mobile number/email or password." };
  }

  const { data: authUserRes, error: authLookupError } = await adminSupabase.auth.admin.getUserById(
    userRow.id
  );
  const authEmail = authUserRes?.user?.email;
  if (authLookupError || !authEmail) {
    return { success: false, error: "Invalid mobile number/email or password." };
  }

  const { error: signInError } = await supabase.auth.signInWithPassword({
    email: authEmail,
    password: parsed.data.password,
  });

  if (signInError) {
    return { success: false, error: "Invalid mobile number/email or password." };
  }

  const accountStatus = userRow.status as AccountStatus;
  if (accountStatus !== "active") {
    await supabase.auth.signOut();
    return { success: false, error: statusBlockedMessage(accountStatus) };
  }

  revalidatePath("/", "layout");
  return { success: true, data: { redirectTo: isSafeRedirectPath(parsed.data.next) } };
}

export async function signUpAction(
  input: unknown
): Promise<ActionResult<{ status: "pending_approval" }>> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid sign-up details." };
  }

  const normalizedPhone = normalizePhoneNumber(parsed.data.phone);
  if (!normalizedPhone) {
    return { success: false, error: "Enter a valid mobile number." };
  }
  const normalizedEmail = normalizeOptionalEmail(parsed.data.email);

  let adminSupabase;
  try {
    adminSupabase = createAdminSupabaseClient();
  } catch (err) {
    return { success: false, error: getErrorMessage(err) };
  }

  // Enforce uniqueness for phone and optional email across both users and players
  const [userPhoneRes, playerPhoneRes, userEmailRes, playerEmailRes] = await Promise.all([
    adminSupabase.from("users").select("id").eq("phone", normalizedPhone).maybeSingle(),
    adminSupabase.from("players").select("id").eq("primary_phone", normalizedPhone).maybeSingle(),
    normalizedEmail
      ? adminSupabase.from("users").select("id").eq("email", normalizedEmail).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    normalizedEmail
      ? adminSupabase.from("players").select("id").eq("primary_email", normalizedEmail).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (userPhoneRes.data || playerPhoneRes.data) {
    return { success: false, error: "This phone number is already registered." };
  }
  if (normalizedEmail && (userEmailRes.data || playerEmailRes.data)) {
    return { success: false, error: "This email address is already registered." };
  }

  const authEmail = normalizedEmail ?? buildPhoneAuthEmail(normalizedPhone);

  const { error } = await adminSupabase.auth.admin.createUser({
    email: authEmail,
    password: parsed.data.password,
    email_confirm: true,
    user_metadata: {
      full_name: parsed.data.fullName,
      signup_type: "player",
      contact_email: normalizedEmail,
      contact_phone: normalizedPhone,
    },
  });

  if (error) {
    return {
      success: false,
      error: friendlyContactUniqueError(error, error.message || "Unable to submit signup request."),
    };
  }

  revalidatePath("/admin");
  return {
    success: true,
    data: { status: "pending_approval" },
  };
}

export async function signOutAction(): Promise<void> {
  const supabase = await createServerSupabaseClient();
  if (supabase) {
    await supabase.auth.signOut();
  }
  revalidatePath("/", "layout");
  redirect("/login");
}

export async function forgotPasswordAction(input: unknown): Promise<ActionResult> {
  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid email address." };
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return { success: false, error: "Supabase is not configured yet." };
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${appUrl}/auth/callback?next=/profile`,
  });

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function updateProfileAction(input: unknown): Promise<ActionResult> {
  const parsed = updateProfileSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid profile data." };
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) return { success: false, error: "Supabase is not configured." };

  const { data: userRes, error: authErr } = await supabase.auth.getUser();
  if (authErr || !userRes.user) {
    return { success: false, error: "Authentication required." };
  }

  const userId = userRes.user.id;

  const { error: profileErr } = await supabase
    .from("user_profiles")
    .upsert({
      user_id: userId,
      full_name: parsed.data.fullName,
      display_name: parsed.data.displayName || null,
      city: parsed.data.city || null,
      state: parsed.data.state || null,
      country: parsed.data.country || "India",
      bio: parsed.data.bio || null,
    });

  if (profileErr) return { success: false, error: profileErr.message };

  if (parsed.data.phone !== undefined) {
    const normalizedPhone = normalizePhoneNumber(parsed.data.phone);
    const { error: userErr } = await supabase
      .from("users")
      .update({ phone: normalizedPhone })
      .eq("id", userId);
    if (userErr) {
      return {
        success: false,
        error: friendlyContactUniqueError(userErr, userErr.message),
      };
    }
  }

  revalidatePath("/profile");
  revalidatePath("/", "layout");
  return { success: true };
}

export async function assignGlobalRoleAction(input: unknown): Promise<ActionResult> {
  const parsed = assignGlobalRoleSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid role assignment." };
  }
  try {
    await assignGlobalRole(parsed.data.userId, parsed.data.roleCode);
    revalidatePath("/admin");
    return { success: true };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}

export async function revokeGlobalRoleAction(input: unknown): Promise<ActionResult> {
  const parsed = revokeGlobalRoleSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid role revocation." };
  }
  try {
    await revokeGlobalRole(parsed.data.userId, parsed.data.roleCode);
    revalidatePath("/admin");
    return { success: true };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}

export async function assignTournamentRoleAction(input: unknown): Promise<ActionResult> {
  const parsed = assignTournamentRoleSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid tournament role assignment.",
    };
  }
  try {
    await assignTournamentRole(parsed.data);
    revalidatePath("/admin");
    return { success: true };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}

export async function revokeTournamentRoleAction(input: unknown): Promise<ActionResult> {
  const parsed = revokeTournamentRoleSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid revocation request." };
  }
  try {
    await revokeTournamentRole(parsed.data.tournamentRoleId);
    revalidatePath("/admin");
    return { success: true };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}

export async function updateUserStatusAction(input: unknown): Promise<ActionResult> {
  const parsed = updateUserStatusSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid account status." };
  }
  try {
    await updateUserAccountStatus(parsed.data);
    revalidatePath("/admin");
    revalidatePath("/players");
    return { success: true };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}
