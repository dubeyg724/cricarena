import { ShieldCheck, User } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { SetupBanner } from "@/components/layout/setup-banner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ProfileForm } from "@/components/profile/profile-form";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { requireAuthenticatedUser } from "@/lib/auth/session";
import { ROLE_DEFINITIONS } from "@/lib/auth/rbac";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const connected = isSupabaseConfigured();
  const user = connected ? await requireAuthenticatedUser("/profile") : null;

  return (
    <AppShell
      isConnected={connected}
      currentUser={user}
      pageTitle="My Profile"
      pageSubtitle="Manage your account profile and inspect your assigned global and tournament roles"
    >
      <SetupBanner isConnected={connected} />

      {!user ? (
        <EmptyState
          icon={User}
          title="Sign in required once Supabase is connected"
          description="Configure .env.local with your Supabase credentials, apply the migrations, and sign in to view and edit your persisted user profile."
          actionLabel="Go to Sign In"
          actionHref="/login"
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Personal Details</CardTitle>
              <CardDescription>
                {[user.phone, user.email].filter(Boolean).join(" · ") || "No contact info"} · Account status:{" "}
                {user.status}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ProfileForm
                initial={{
                  fullName: user.fullName,
                  displayName: user.displayName ?? "",
                  phone: user.phone ?? "",
                  city: user.city ?? "",
                  state: user.state ?? "",
                  country: user.country,
                  bio: user.bio ?? "",
                }}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                Assigned Roles
              </CardTitle>
              <CardDescription>Enforced by PostgreSQL RLS policies</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Global Roles
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {user.globalRoles.length === 0 ? (
                    <span className="text-xs text-slate-500">None assigned</span>
                  ) : (
                    user.globalRoles.map((r) => (
                      <Badge key={r} variant={r === "super_admin" ? "success" : "navy"}>
                        {ROLE_DEFINITIONS[r].shortLabel}
                      </Badge>
                    ))
                  )}
                </div>
              </div>

              <div>
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Tournament-Specific Roles
                </p>
                {user.tournamentRoles.length === 0 ? (
                  <p className="text-xs text-slate-500">No tournament assignments yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {user.tournamentRoles.map((tr) => (
                      <li
                        key={tr.id}
                        className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                      >
                        <span className="font-medium text-slate-800">{tr.tournamentName}</span>
                        <Badge variant="live">{ROLE_DEFINITIONS[tr.role].shortLabel}</Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
