"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isSafeRedirectPath } from "@/lib/auth/rbac";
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
import type { ActionResult } from "@/domain/types/database";
import { getErrorMessage } from "@/lib/utils";

export async function signInAction(input: unknown): Promise<ActionResult<{ redirectTo: string }>> {
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid credentials." };
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return { success: false, error: "Supabase is not configured yet. Set .env.local values first." };
  }

  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath("/", "layout");
  return { success: true, data: { redirectTo: isSafeRedirectPath(parsed.data.next) } };
}

export async function signUpAction(
  input: unknown
): Promise<ActionResult<{ needsEmailConfirmation: boolean }>> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid sign-up details." };
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return { success: false, error: "Supabase is not configured yet. Set .env.local values first." };
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    phone: parsed.data.phone || undefined,
    options: {
      data: { full_name: parsed.data.fullName },
      emailRedirectTo: `${appUrl}/auth/callback`,
    },
  });

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath("/", "layout");
  return {
    success: true,
    data: { needsEmailConfirmation: !data.session },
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
    const { error: userErr } = await supabase
      .from("users")
      .update({ phone: parsed.data.phone || null })
      .eq("id", userId);
    if (userErr) return { success: false, error: userErr.message };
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
    return { success: true };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}
