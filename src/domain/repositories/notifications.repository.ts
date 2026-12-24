import "server-only";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  entityType: string | null;
  entityId: string | null;
  isRead: boolean;
  createdAt: string;
}

export async function listMyNotifications(limit = 20): Promise<NotificationItem[]> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return [];

  const { data: userRes } = await supabase.auth.getUser();
  if (!userRes.user) return [];

  const { data, error } = await supabase
    .from("notifications")
    .select("id, type, title, message, entity_type, entity_id, is_read, created_at")
    .eq("recipient_user_id", userRes.user.id)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) return [];

  return (data ?? []).map((n) => ({
    id: n.id,
    type: n.type,
    title: n.title,
    message: n.message,
    entityType: n.entity_type ?? null,
    entityId: n.entity_id ?? null,
    isRead: Boolean(n.is_read),
    createdAt: String(n.created_at),
  }));
}

export async function getUnreadNotificationCount(): Promise<number> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) return 0;

  const { data: userRes } = await supabase.auth.getUser();
  if (!userRes.user) return 0;

  const { count, error } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("recipient_user_id", userRes.user.id)
    .eq("is_read", false);

  if (error) return 0;
  return count ?? 0;
}
