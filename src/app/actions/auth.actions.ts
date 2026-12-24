"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { isSafeRedirectPath } from "@/lib/auth/rbac";
import { assertSuperAdminAction } from "@/lib/auth/session";
import {
  buildPhoneAuthEmail,
  buildPlayerCodeAuthEmail,
  isPlayerCode,
  normalizeOptionalEmail,
  normalizePhoneNumber,
  normalizePlayerCode,
} from "@/lib/phone";
import {
  approveAccountRequestSchema,
  assignGlobalRoleSchema,
  assignTournamentRoleSchema,
  deleteUserSchema,
  forgotPasswordSchema,
  rejectAccountRequestSchema,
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
import {
  approveAccountRequest,
  rejectAccountRequest,
} from "@/domain/repositories/account-requests.repository";
import type { AccountStatus, ActionResult } from "@/domain/types/database";
import { getErrorMessage } from "@/lib/utils";

const ALLOWED_AVATAR_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_AVATAR_BYTES = 100 * 1024; // 100 KB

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
  const isCode = !isEmail && isPlayerCode(rawIdentifier);
  const normalizedEmail = isEmail ? normalizeOptionalEmail(rawIdentifier) : null;
  const normalizedPhone = !isEmail && !isCode ? normalizePhoneNumber(rawIdentifier) : null;
  const normalizedCode = isCode ? normalizePlayerCode(rawIdentifier) : null;

  let adminSupabase;
  try {
    adminSupabase = createAdminSupabaseClient();
  } catch (err) {
    return { success: false, error: getErrorMessage(err) };
  }

  let targetUserId: string | null = null;
  let targetStatus: AccountStatus = "active";

  if (normalizedCode) {
    const { data: playerRow, error: playerLookupErr } = await adminSupabase
      .from("players")
      .select("id, player_code, full_name, user_id, primary_email, primary_phone, is_active")
      .eq("player_code", normalizedCode)
      .maybeSingle();

    if (playerLookupErr || !playerRow) {
      return { success: false, error: "Invalid Player ID, mobile number/email, or password." };
    }

    if (playerRow.user_id) {
      const { data: linkedUser } = await adminSupabase
        .from("users")
        .select("id, status")
        .eq("id", playerRow.user_id)
        .maybeSingle();
      if (!linkedUser) {
        return { success: false, error: "Invalid Player ID, mobile number/email, or password." };
      }
      targetUserId = linkedUser.id;
      targetStatus = linkedUser.status as AccountStatus;
    } else {
      // First-time login for an active admin-created player using the default password
      if (!playerRow.is_active) {
        return {
          success: false,
          error:
            "Your account is awaiting Super Admin approval. You will be able to sign in once approved.",
        };
      }

      const defaultPassword = process.env.DEFAULT_PLAYER_PASSWORD ?? "12345678";
      if (parsed.data.password !== defaultPassword) {
        return { success: false, error: "Invalid Player ID, mobile number/email, or password." };
      }

      const contactEmail = normalizeOptionalEmail(playerRow.primary_email);
      const contactPhone = normalizePhoneNumber(playerRow.primary_phone);
      const authEmail =
        contactEmail ??
        (contactPhone
          ? buildPhoneAuthEmail(contactPhone)
          : buildPlayerCodeAuthEmail(playerRow.player_code));

      const { data: created, error: createErr } = await adminSupabase.auth.admin.createUser({
        email: authEmail,
        password: defaultPassword,
        email_confirm: true,
        user_metadata: {
          full_name: playerRow.full_name,
          signup_type: "admin_player_claim",
          contact_email: contactEmail,
          contact_phone: contactPhone,
        },
      });

      if (createErr || !created.user) {
        return {
          success: false,
          error: friendlyContactUniqueError(
            createErr,
            createErr?.message || "Unable to activate player login account."
          ),
        };
      }

      const newUserId = created.user.id;
      await adminSupabase.from("players").update({ user_id: newUserId }).eq("id", playerRow.id);

      // Assign the restricted global 'player' role so sidebar & access match player accounts
      const { data: playerRole } = await adminSupabase
        .from("roles")
        .select("id")
        .eq("code", "player")
        .maybeSingle();
      if (playerRole?.id) {
        await adminSupabase
          .from("user_roles")
          .upsert({ user_id: newUserId, role_id: playerRole.id }, { onConflict: "user_id,role_id" });
      }

      targetUserId = newUserId;
      targetStatus = "active";
    }
  } else {
    let userQuery = adminSupabase.from("users").select("id, status, email, phone");
    if (isEmail && normalizedEmail) {
      userQuery = userQuery.eq("email", normalizedEmail);
    } else if (normalizedPhone) {
      userQuery = userQuery.eq("phone", normalizedPhone);
    } else {
      return { success: false, error: "Enter a valid Player ID, mobile number, or email address." };
    }

    const { data: userRow, error: lookupError } = await userQuery.maybeSingle();
    if (lookupError || !userRow) {
      return { success: false, error: "Invalid Player ID, mobile number/email, or password." };
    }
    targetUserId = userRow.id;
    targetStatus = userRow.status as AccountStatus;
  }

  if (!targetUserId) {
    return { success: false, error: "Invalid Player ID, mobile number/email, or password." };
  }

  const { data: authUserRes, error: authLookupError } = await adminSupabase.auth.admin.getUserById(
    targetUserId
  );
  const authEmail = authUserRes?.user?.email;
  if (authLookupError || !authEmail) {
    return { success: false, error: "Invalid Player ID, mobile number/email, or password." };
  }

  const { error: signInError } = await supabase.auth.signInWithPassword({
    email: authEmail,
    password: parsed.data.password,
  });

  if (signInError) {
    return { success: false, error: "Invalid Player ID, mobile number/email, or password." };
  }

  if (targetStatus !== "active") {
    await supabase.auth.signOut();
    return { success: false, error: statusBlockedMessage(targetStatus) };
  }

  revalidatePath("/", "layout");
  return { success: true, data: { redirectTo: isSafeRedirectPath(parsed.data.next) } };
}

/**
 * Public registration — strictly assigns the restricted 'player' role server-side.
 * Any role fields submitted by a client are ignored.
 * Supports either FormData (with optional avatar file) or a plain JSON object.
 */
export async function signUpAction(
  input: FormData | unknown
): Promise<ActionResult<{ status: "pending_approval" }>> {
  let rawFields: Record<string, unknown>;
  let avatarFile: File | null = null;

  if (input instanceof FormData) {
    rawFields = {
      fullName: String(input.get("fullName") ?? ""),
      phone: String(input.get("phone") ?? ""),
      email: String(input.get("email") ?? ""),
      password: String(input.get("password") ?? ""),
      avatarUrl: String(input.get("avatarUrl") ?? ""),
    };
    const fileCandidate = input.get("avatarFile");
    if (fileCandidate instanceof File && fileCandidate.size > 0) {
      avatarFile = fileCandidate;
    }
  } else if (input && typeof input === "object") {
    const obj = input as Record<string, unknown>;
    rawFields = {
      fullName: obj.fullName,
      phone: obj.phone,
      email: obj.email,
      password: obj.password,
      avatarUrl: obj.avatarUrl,
    };
  } else {
    return { success: false, error: "Invalid sign-up details." };
  }

  if (avatarFile) {
    if (!ALLOWED_AVATAR_TYPES.has(avatarFile.type)) {
      return { success: false, error: "Profile photograph must be JPEG, PNG, or WebP." };
    }
    if (avatarFile.size > MAX_AVATAR_BYTES) {
      return { success: false, error: "Profile photograph must be 100 KB or smaller." };
    }
  }

  const parsed = signUpSchema.safeParse(rawFields);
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
  const initialAvatarUrl = parsed.data.avatarUrl?.trim() || null;

  const { data: created, error } = await adminSupabase.auth.admin.createUser({
    email: authEmail,
    password: parsed.data.password,
    email_confirm: true,
    user_metadata: {
      full_name: parsed.data.fullName,
      signup_type: "player",
      contact_email: normalizedEmail,
      contact_phone: normalizedPhone,
      avatar_url: initialAvatarUrl,
    },
  });

  if (error || !created.user) {
    return {
      success: false,
      error: friendlyContactUniqueError(error, error?.message || "Unable to submit signup request."),
    };
  }

  // Upload optional profile photo after user creation (non-fatal if storage bucket missing)
  if (avatarFile) {
    const ext =
      avatarFile.type === "image/png"
        ? "png"
        : avatarFile.type === "image/webp"
          ? "webp"
          : "jpg";
    const filePath = `${created.user.id}/avatar.${ext}`;
    const bytes = new Uint8Array(await avatarFile.arrayBuffer());
    const { error: uploadErr } = await adminSupabase.storage
      .from("player-avatars")
      .upload(filePath, bytes, {
        contentType: avatarFile.type,
        upsert: true,
      });

    if (!uploadErr) {
      const { data: pub } = adminSupabase.storage.from("player-avatars").getPublicUrl(filePath);
      if (pub?.publicUrl) {
        await Promise.all([
          adminSupabase
            .from("user_profiles")
            .update({ avatar_url: pub.publicUrl })
            .eq("user_id", created.user.id),
          adminSupabase
            .from("player_profiles")
            .update({ avatar_url: pub.publicUrl })
            .eq("player_id", (await adminSupabase.from("players").select("id").eq("user_id", created.user.id).maybeSingle()).data?.id ?? ""),
        ]);
      }
    }
  }

  revalidatePath("/admin");
  revalidatePath("/account-requests");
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

export async function updateProfileAction(
  input: FormData | unknown
): Promise<ActionResult<{ avatarUrl?: string | null }>> {
  let rawFields: Record<string, unknown>;
  let avatarFile: File | null = null;

  if (input instanceof FormData) {
    rawFields = {
      fullName: String(input.get("fullName") ?? ""),
      displayName: String(input.get("displayName") ?? ""),
      phone: String(input.get("phone") ?? ""),
      city: String(input.get("city") ?? ""),
      state: String(input.get("state") ?? ""),
      country: String(input.get("country") ?? "India"),
      bio: String(input.get("bio") ?? ""),
    };
    const fileCandidate = input.get("avatarFile");
    if (fileCandidate instanceof File && fileCandidate.size > 0) {
      avatarFile = fileCandidate;
    }
  } else if (input && typeof input === "object") {
    rawFields = input as Record<string, unknown>;
  } else {
    return { success: false, error: "Invalid profile data." };
  }

  if (avatarFile) {
    if (!ALLOWED_AVATAR_TYPES.has(avatarFile.type)) {
      return { success: false, error: "Profile photograph must be JPEG, PNG, or WebP." };
    }
    if (avatarFile.size > MAX_AVATAR_BYTES) {
      return { success: false, error: "Profile photograph must be 100 KB or smaller." };
    }
  }

  const parsed = updateProfileSchema.safeParse(rawFields);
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
  let uploadedAvatarUrl: string | undefined;

  if (avatarFile) {
    let adminSupabase;
    try {
      adminSupabase = createAdminSupabaseClient();
    } catch (err) {
      return { success: false, error: getErrorMessage(err) };
    }
    const ext =
      avatarFile.type === "image/png"
        ? "png"
        : avatarFile.type === "image/webp"
          ? "webp"
          : "jpg";
    const filePath = `${userId}/avatar.${ext}`;
    const bytes = new Uint8Array(await avatarFile.arrayBuffer());
    const { error: uploadErr } = await adminSupabase.storage
      .from("player-avatars")
      .upload(filePath, bytes, {
        contentType: avatarFile.type,
        upsert: true,
      });

    if (uploadErr) {
      return { success: false, error: `Photo upload failed: ${uploadErr.message}` };
    }

    const { data: pub } = adminSupabase.storage.from("player-avatars").getPublicUrl(filePath);
    if (pub?.publicUrl) {
      // Cache-bust URL so the newly uploaded photo renders immediately
      uploadedAvatarUrl = `${pub.publicUrl}?v=${Date.now()}`;
      const { data: linkedPlayer } = await adminSupabase
        .from("players")
        .select("id")
        .eq("user_id", userId)
        .maybeSingle();
      if (linkedPlayer?.id) {
        await adminSupabase
          .from("player_profiles")
          .update({ avatar_url: uploadedAvatarUrl })
          .eq("player_id", linkedPlayer.id);
      }
    }
  }

  const profilePatch: Record<string, unknown> = {
    user_id: userId,
    full_name: parsed.data.fullName,
    display_name: parsed.data.displayName || null,
    city: parsed.data.city || null,
    state: parsed.data.state || null,
    country: parsed.data.country || "India",
    bio: parsed.data.bio || null,
  };
  if (uploadedAvatarUrl) {
    profilePatch.avatar_url = uploadedAvatarUrl;
  }

  const { error: profileErr } = await supabase.from("user_profiles").upsert(profilePatch);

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
  return { success: true, data: { avatarUrl: uploadedAvatarUrl } };
}

export async function assignGlobalRoleAction(input: unknown): Promise<ActionResult> {
  const parsed = assignGlobalRoleSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid role assignment." };
  }
  try {
    await assertSuperAdminAction();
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
    await assertSuperAdminAction();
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
    await assertSuperAdminAction();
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
    await assertSuperAdminAction();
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
    await assertSuperAdminAction();
    await updateUserAccountStatus(parsed.data);
    revalidatePath("/admin");
    revalidatePath("/account-requests");
    revalidatePath("/players");
    revalidatePath("/dashboard");
    return { success: true };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}

export async function approveAccountRequestAction(input: unknown): Promise<ActionResult> {
  const parsed = approveAccountRequestSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid request." };
  }
  try {
    await assertSuperAdminAction();
    await approveAccountRequest(parsed.data.requestId);
    revalidatePath("/account-requests");
    revalidatePath("/admin");
    revalidatePath("/players");
    revalidatePath("/dashboard");
    revalidatePath("/", "layout");
    return { success: true };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}

export async function rejectAccountRequestAction(input: unknown): Promise<ActionResult> {
  const parsed = rejectAccountRequestSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Rejection reason is required." };
  }
  try {
    await assertSuperAdminAction();
    await rejectAccountRequest(parsed.data.requestId, parsed.data.reason);
    revalidatePath("/account-requests");
    revalidatePath("/admin");
    revalidatePath("/dashboard");
    revalidatePath("/", "layout");
    return { success: true };
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }
}

export async function permanentlyDeleteUserAction(input: unknown): Promise<ActionResult> {
  const parsed = deleteUserSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Confirmation required." };
  }

  let actor;
  try {
    actor = await assertSuperAdminAction();
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }

  if (parsed.data.userId === actor.id) {
    return { success: false, error: "You cannot permanently delete your own Super Admin account." };
  }

  let adminSupabase;
  try {
    adminSupabase = createAdminSupabaseClient();
  } catch (error) {
    return { success: false, error: getErrorMessage(error) };
  }

  // Prepare DB records atomically: checks last Super Admin safeguard, releases phone/email,
  // deletes or anonymizes linked player data, and logs a non-PII security event.
  const { error: prepErr } = await adminSupabase.rpc("prepare_user_for_permanent_delete", {
    p_target_user_id: parsed.data.userId,
    p_actor_id: actor.id,
  });

  if (prepErr) {
    if (
      prepErr.message.toLowerCase().includes("could not find the function") ||
      prepErr.message.toLowerCase().includes("schema cache")
    ) {
      return {
        success: false,
        error:
          "Database migration 00014 is required before deleting users. Apply supabase/migrations/00012, 00013, and 00014 in your Supabase SQL Editor, then try again.",
      };
    }
    return { success: false, error: prepErr.message };
  }

  // Delete Supabase Auth account + identities (cascades public.users, profiles, roles, requests, notifications)
  const { error: deleteErr } = await adminSupabase.auth.admin.deleteUser(parsed.data.userId);
  if (deleteErr) {
    return { success: false, error: deleteErr.message };
  }

  revalidatePath("/admin");
  revalidatePath("/account-requests");
  revalidatePath("/players");
  revalidatePath("/dashboard");
  revalidatePath("/", "layout");
  return { success: true };
}

export async function markNotificationReadAction(notificationId: string): Promise<ActionResult> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return { success: false, error: "Supabase is not configured." };

  const { data: userRes } = await supabase.auth.getUser();
  if (!userRes.user) return { success: false, error: "Authentication required." };

  const { error } = await supabase
    .from("notifications")
    .update({ is_read: true })
    .eq("id", notificationId)
    .eq("recipient_user_id", userRes.user.id);

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function markAllNotificationsReadAction(): Promise<ActionResult> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return { success: false, error: "Supabase is not configured." };

  const { data: userRes } = await supabase.auth.getUser();
  if (!userRes.user) return { success: false, error: "Authentication required." };

  const { error } = await supabase
    .from("notifications")
    .update({ is_read: true })
    .eq("recipient_user_id", userRes.user.id)
    .eq("is_read", false);

  if (error) return { success: false, error: error.message };
  return { success: true };
}
