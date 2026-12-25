import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { AccountStatus, RoleCode } from "@/domain/types/database";

export interface ManagedUserRow {
  id: string;
  email: string | null;
  phone: string | null;
  status: AccountStatus;
  createdAt: string;
  fullName: string;
  displayName: string | null;
  city: string | null;
  state: string | null;
  globalRoles: RoleCode[];
  tournamentRoles: Array<{
    id: string;
    tournamentId: string;
    tournamentName: string;
    role: RoleCode;
  }>;
}

export interface AuditLogEntry {
  id: string;
  actorUserId: string | null;
  tournamentId: string | null;
  entityType: string;
  action: string;
  newValues: Record<string, unknown> | null;
  oldValues: Record<string, unknown> | null;
  createdAt: string;
}

export async function listManagedUsers(): Promise<ManagedUserRow[]> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return [];

  const usersRes = await supabase
    .from("users")
    .select("id, email, phone, status, created_at")
    .order("created_at", { ascending: false })
    .limit(500);

  if (usersRes.error) {
    throw new Error(usersRes.error.message);
  }
  const users = usersRes.data ?? [];
  if (users.length === 0) return [];

  const userIds = users.map((u) => u.id);
  const [profilesRes, globalRes, tourRolesRes] = await Promise.all([
    supabase
      .from("user_profiles")
      .select("user_id, full_name, display_name, city, state")
      .in("user_id", userIds),
    supabase.from("user_roles").select("user_id, roles(code)").in("user_id", userIds),
    supabase
      .from("tournament_user_roles")
      .select("id, user_id, tournament_id, roles(code), tournaments(name)")
      .in("user_id", userIds),
  ]);

  const profileMap = new Map<
    string,
    { full_name: string; display_name: string | null; city: string | null; state: string | null }
  >();
  for (const p of profilesRes.data ?? []) {
    profileMap.set(p.user_id, p);
  }

  const globalMap = new Map<string, RoleCode[]>();
  for (const row of (globalRes.data ?? []) as Array<{ user_id: string; roles?: { code?: RoleCode } | null }>) {
    const code = row.roles?.code;
    if (!code) continue;
    const list = globalMap.get(row.user_id) ?? [];
    list.push(code);
    globalMap.set(row.user_id, list);
  }

  const tourMap = new Map<
    string,
    Array<{ id: string; tournamentId: string; tournamentName: string; role: RoleCode }>
  >();
  for (const row of (tourRolesRes.data ?? []) as Array<{
    id: string;
    user_id: string;
    tournament_id: string;
    roles?: { code?: RoleCode } | null;
    tournaments?: { name?: string } | null;
  }>) {
    const role = row.roles?.code;
    if (!role) continue;
    const list = tourMap.get(row.user_id) ?? [];
    list.push({
      id: row.id,
      tournamentId: row.tournament_id,
      tournamentName: row.tournaments?.name ?? "Tournament",
      role,
    });
    tourMap.set(row.user_id, list);
  }

  return (usersRes.data ?? []).map((u) => {
    const prof = profileMap.get(u.id);
    const email = u.email ? String(u.email) : null;
    return {
      id: u.id,
      email,
      phone: u.phone ?? null,
      status: u.status as AccountStatus,
      createdAt: String(u.created_at),
      fullName: prof?.full_name ?? (email ? email.split("@")[0] : null) ?? u.phone ?? "Player",
      displayName: prof?.display_name ?? null,
      city: prof?.city ?? null,
      state: prof?.state ?? null,
      globalRoles: globalMap.get(u.id) ?? [],
      tournamentRoles: tourMap.get(u.id) ?? [],
    };
  });
}

export async function listRecentActivitySummary(
  limit = 5
): Promise<Array<{ id: string; entityType: string; action: string; createdAt: string }>> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("audit_logs")
    .select("id, entity_type, action, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) return [];

  return (data ?? []).map((row) => ({
    id: row.id,
    entityType: row.entity_type,
    action: row.action,
    createdAt: String(row.created_at),
  }));
}

export async function listRecentAuditLogs(limit = 15): Promise<AuditLogEntry[]> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from("audit_logs")
    .select("id, actor_user_id, tournament_id, entity_type, action, old_values, new_values, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) return [];

  return (data ?? []).map((row) => ({
    id: row.id,
    actorUserId: row.actor_user_id ?? null,
    tournamentId: row.tournament_id ?? null,
    entityType: row.entity_type,
    action: row.action,
    oldValues: (row.old_values as Record<string, unknown> | null) ?? null,
    newValues: (row.new_values as Record<string, unknown> | null) ?? null,
    createdAt: String(row.created_at),
  }));
}

export async function assignGlobalRole(userId: string, roleCode: RoleCode) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase.rpc("assign_global_role", {
    p_target_user_id: userId,
    p_role_code: roleCode,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function revokeGlobalRole(userId: string, roleCode: RoleCode) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase.rpc("revoke_global_role", {
    p_target_user_id: userId,
    p_role_code: roleCode,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function assignTournamentRole(params: {
  tournamentId: string;
  userId: string;
  roleCode: RoleCode;
}) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase.rpc("assign_tournament_role", {
    p_tournament_id: params.tournamentId,
    p_target_user_id: params.userId,
    p_role_code: params.roleCode,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function revokeTournamentRole(tournamentRoleId: string) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase.rpc("revoke_tournament_role", {
    p_tournament_role_id: tournamentRoleId,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function updateUserAccountStatus(params: {
  userId: string;
  status: AccountStatus;
  reason?: string;
}) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase.rpc("update_user_account_status", {
    p_target_user_id: params.userId,
    p_new_status: params.status,
    p_reason: params.reason ?? null,
  });
  if (error) throw new Error(error.message);
  return data;
}
