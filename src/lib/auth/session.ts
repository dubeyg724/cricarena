import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { isSyntheticAuthEmail } from "@/lib/phone";
import type { AccountStatus, RoleCode } from "@/domain/types/database";

export interface CurrentUserContext {
  id: string;
  email: string | null;
  phone: string | null;
  status: AccountStatus;
  fullName: string;
  displayName: string | null;
  avatarUrl: string | null;
  city: string | null;
  state: string | null;
  country: string;
  bio: string | null;
  globalRoles: RoleCode[];
  tournamentRoles: Array<{
    id: string;
    tournamentId: string;
    tournamentName: string;
    role: RoleCode;
  }>;
  isSuperAdmin: boolean;
}

export const getCurrentUserContext = cache(async (): Promise<CurrentUserContext | null> => {
  if (!isSupabaseConfigured()) return null;

  const supabase = await createServerSupabaseClient();
  if (!supabase) return null;

  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) return null;

  const userId = authData.user.id;

  const [userRes, profileRes, globalRolesRes, tournamentRolesRes] = await Promise.all([
    supabase.from("users").select("id, email, phone, status").eq("id", userId).maybeSingle(),
    supabase
      .from("user_profiles")
      .select("full_name, display_name, avatar_url, city, state, country, bio")
      .eq("user_id", userId)
      .maybeSingle(),
    supabase.from("user_roles").select("roles(code)").eq("user_id", userId),
    supabase
      .from("tournament_user_roles")
      .select("id, tournament_id, roles(code), tournaments(name)")
      .eq("user_id", userId),
  ]);

  const globalRoles = ((globalRolesRes.data ?? []) as Array<{ roles?: { code?: RoleCode } | null }>)
    .map((r) => r.roles?.code)
    .filter((code): code is RoleCode => Boolean(code));

  const tournamentRoles = (
    (tournamentRolesRes.data ?? []) as Array<{
      id: string;
      tournament_id: string;
      roles?: { code?: RoleCode } | null;
      tournaments?: { name?: string } | null;
    }>
  )
    .map((row) => ({
      id: row.id,
      tournamentId: row.tournament_id,
      tournamentName: row.tournaments?.name ?? "Tournament",
      role: row.roles?.code as RoleCode,
    }))
    .filter((r) => Boolean(r.role));

  const rawAuthEmail = isSyntheticAuthEmail(authData.user.email) ? null : (authData.user.email ?? null);
  const displayEmail = userRes.data?.email ? String(userRes.data.email) : rawAuthEmail;

  return {
    id: userId,
    email: displayEmail,
    phone: userRes.data?.phone ?? null,
    status: (userRes.data?.status ?? "active") as AccountStatus,
    fullName:
      profileRes.data?.full_name ??
      (authData.user.user_metadata?.full_name as string | undefined) ??
      displayEmail?.split("@")[0] ??
      userRes.data?.phone ??
      "Player",
    displayName: profileRes.data?.display_name ?? null,
    avatarUrl: profileRes.data?.avatar_url ?? null,
    city: profileRes.data?.city ?? null,
    state: profileRes.data?.state ?? null,
    country: profileRes.data?.country ?? "India",
    bio: profileRes.data?.bio ?? null,
    globalRoles,
    tournamentRoles,
    isSuperAdmin: globalRoles.includes("super_admin"),
  };
});

export async function requireAuthenticatedUser(nextPath = "/"): Promise<CurrentUserContext> {
  const ctx = await getCurrentUserContext();
  if (!ctx) {
    redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  }
  if (ctx.status !== "active") {
    redirect(`/login?error=${ctx.status === "pending_approval" ? "pending_approval" : "account_not_active"}`);
  }
  return ctx;
}

export async function requireSuperAdminContext(): Promise<CurrentUserContext> {
  const ctx = await requireAuthenticatedUser("/admin");
  if (!ctx.isSuperAdmin) {
    redirect("/dashboard?error=unauthorized");
  }
  return ctx;
}

export async function assertSuperAdminAction(): Promise<CurrentUserContext> {
  const ctx = await getCurrentUserContext();
  if (!ctx || ctx.status !== "active" || !ctx.isSuperAdmin) {
    throw new Error("Unauthorized: Global Super Admin access required.");
  }
  return ctx;
}
