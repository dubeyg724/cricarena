import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type AccountRequestStatus = "pending" | "approved" | "rejected";

export interface AccountRequestRow {
  id: string;
  userId: string;
  requestedRole: string;
  status: AccountRequestStatus;
  rejectionReason: string | null;
  reviewedBy: string | null;
  reviewerName: string | null;
  reviewedAt: string | null;
  createdAt: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  avatarUrl: string | null;
}

export interface AccountRequestsListResult {
  rows: AccountRequestRow[];
  migrationMissing: boolean;
  error?: string;
}

function isMissingTableError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("could not find the table") ||
    lower.includes("does not exist") ||
    lower.includes("schema cache")
  );
}

export async function listAccountRequestsSafe(
  status?: AccountRequestStatus
): Promise<AccountRequestsListResult> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return { rows: [], migrationMissing: false };

  let query = supabase
    .from("account_requests")
    .select("id, user_id, requested_role, status, rejection_reason, reviewed_by, reviewed_at, created_at")
    .order("created_at", { ascending: false });

  if (status) {
    query = query.eq("status", status);
  }

  const reqRes = await query;
  if (reqRes.error) {
    if (isMissingTableError(reqRes.error.message)) {
      return {
        rows: [],
        migrationMissing: true,
        error: reqRes.error.message,
      };
    }
    return { rows: [], migrationMissing: false, error: reqRes.error.message };
  }

  const rows = reqRes.data ?? [];
  if (rows.length === 0) return { rows: [], migrationMissing: false };

  const userIds = Array.from(
    new Set(
      rows.flatMap((r) => [r.user_id, ...(r.reviewed_by ? [r.reviewed_by] : [])])
    )
  );

  const [usersRes, profilesRes] = await Promise.all([
    supabase.from("users").select("id, email, phone").in("id", userIds),
    supabase.from("user_profiles").select("user_id, full_name, avatar_url").in("user_id", userIds),
  ]);

  const userMap = new Map<string, { email: string | null; phone: string | null }>();
  for (const u of usersRes.data ?? []) {
    userMap.set(u.id, {
      email: u.email ? String(u.email) : null,
      phone: u.phone ?? null,
    });
  }

  const profileMap = new Map<string, { full_name: string; avatar_url: string | null }>();
  for (const p of profilesRes.data ?? []) {
    profileMap.set(p.user_id, p);
  }

  return {
    migrationMissing: false,
    rows: rows.map((r) => {
      const user = userMap.get(r.user_id);
      const prof = profileMap.get(r.user_id);
      const reviewerProf = r.reviewed_by ? profileMap.get(r.reviewed_by) : null;
      return {
        id: r.id,
        userId: r.user_id,
        requestedRole: String(r.requested_role),
        status: r.status as AccountRequestStatus,
        rejectionReason: r.rejection_reason ?? null,
        reviewedBy: r.reviewed_by ?? null,
        reviewerName: reviewerProf?.full_name ?? null,
        reviewedAt: r.reviewed_at ? String(r.reviewed_at) : null,
        createdAt: String(r.created_at),
        fullName: prof?.full_name ?? user?.phone ?? user?.email ?? "Player",
        phone: user?.phone ?? null,
        email: user?.email ?? null,
        avatarUrl: prof?.avatar_url ?? null,
      };
    }),
  };
}

export async function listAccountRequests(
  status?: AccountRequestStatus
): Promise<AccountRequestRow[]> {
  const result = await listAccountRequestsSafe(status);
  if (result.error && !result.migrationMissing) {
    throw new Error(result.error);
  }
  return result.rows;
}

export async function getPendingAccountRequestsCount(): Promise<number> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return 0;

  const { count, error } = await supabase
    .from("account_requests")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending");

  if (error) return 0;
  return count ?? 0;
}

export async function approveAccountRequest(requestId: string) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase.rpc("approve_account_request", {
    p_request_id: requestId,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function rejectAccountRequest(requestId: string, reason: string) {
  const supabase = await createServerSupabaseClient();
  if (!supabase) throw new Error("Supabase is not configured.");

  const { data, error } = await supabase.rpc("reject_account_request", {
    p_request_id: requestId,
    p_reason: reason,
  });
  if (error) throw new Error(error.message);
  return data;
}
