import { ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { SetupBanner } from "@/components/layout/setup-banner";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { UserManagementConsole } from "@/components/admin/user-management-console";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { requireSuperAdminContext } from "@/lib/auth/session";
import { listManagedUsers, listRecentAuditLogs } from "@/domain/repositories/users.repository";
import { listTournaments } from "@/domain/repositories/tournaments.repository";
import { ROLE_DEFINITIONS } from "@/lib/auth/rbac";
import type { RoleCode } from "@/domain/types/database";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const connected = isSupabaseConfigured();

  if (!connected) {
    return (
      <AppShell
        isConnected={false}
        currentUser={null}
        pageTitle="Users, Roles & Audit Logs"
        pageSubtitle="Global Super Admin console for RBAC enforcement and tournament-specific assignments"
      >
        <SetupBanner isConnected={false} />

        <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {(Object.keys(ROLE_DEFINITIONS) as RoleCode[]).map((code) => {
            const def = ROLE_DEFINITIONS[code];
            return (
              <Card key={code}>
                <CardHeader className="flex flex-row items-start justify-between space-y-0">
                  <div>
                    <CardTitle>{def.name}</CardTitle>
                    <CardDescription>{def.scope === "global" ? "Global scope" : "Tournament scope"}</CardDescription>
                  </div>
                  <Badge variant={def.scope === "global" ? "navy" : "success"}>{def.scope}</Badge>
                </CardHeader>
                <CardContent className="text-xs text-slate-600">{def.description}</CardContent>
              </Card>
            );
          })}
        </div>

        <EmptyState
          icon={ShieldCheck}
          title="Connect Supabase to manage users and roles"
          description="All 6 roles, tournament_user_roles, atomic RBAC RPCs (assign_global_role, assign_tournament_role, revoke_*, update_user_account_status), and immutable audit_logs are ready."
          actionLabel="Back to Dashboard"
          actionHref="/"
        />
      </AppShell>
    );
  }

  const currentUser = await requireSuperAdminContext();
  const [users, tournaments, auditLogs] = await Promise.all([
    listManagedUsers(),
    listTournaments(),
    listRecentAuditLogs(40),
  ]);

  return (
    <AppShell
      isConnected={true}
      currentUser={currentUser}
      pageTitle="Users, Roles & Audit Logs"
      pageSubtitle="Global Super Admin console — every change is validated in PostgreSQL and audit-logged"
    >
      <UserManagementConsole
        users={users}
        tournaments={tournaments}
        auditLogs={auditLogs}
        currentUserId={currentUser.id}
      />
    </AppShell>
  );
}
