import { AppShell } from "@/components/layout/app-shell";
import { getCurrentUserContext } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { getPendingAccountRequestsCount } from "@/domain/repositories/account-requests.repository";
import {
  getUnreadNotificationCount,
  listMyNotifications,
} from "@/domain/repositories/notifications.repository";

export default async function AppGroupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const isConnected = isSupabaseConfigured();
  const currentUser = isConnected ? await getCurrentUserContext() : null;

  const [pendingRequestsCount, initialNotifications, initialUnreadCount] =
    isConnected && currentUser
      ? await Promise.all([
          currentUser.isSuperAdmin ? getPendingAccountRequestsCount() : Promise.resolve(0),
          listMyNotifications(20, currentUser.id),
          getUnreadNotificationCount(currentUser.id),
        ])
      : [0, [], 0];

  return (
    <AppShell
      isConnected={isConnected}
      currentUser={currentUser}
      pendingRequestsCount={pendingRequestsCount}
      initialNotifications={initialNotifications}
      initialUnreadCount={initialUnreadCount}
    >
      {children}
    </AppShell>
  );
}
