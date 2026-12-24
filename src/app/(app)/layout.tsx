import { AppShell } from "@/components/layout/app-shell";
import { getCurrentUserContext } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export default async function AppGroupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const isConnected = isSupabaseConfigured();
  const currentUser = isConnected ? await getCurrentUserContext() : null;

  return (
    <AppShell isConnected={isConnected} currentUser={currentUser}>
      {children}
    </AppShell>
  );
}
