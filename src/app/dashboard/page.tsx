import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  Shield,
  ShieldCheck,
  Trophy,
  UserPlus,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { SetupBanner } from "@/components/layout/setup-banner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { SchemaCoverageChart } from "@/components/charts/schema-coverage-chart";
import { getPlatformOverview } from "@/domain/services/platform.service";
import { getCurrentUserContext } from "@/lib/auth/session";
import { formatDate, formatDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const [overview, currentUser, params] = await Promise.all([
    getPlatformOverview(),
    getCurrentUserContext(),
    searchParams,
  ]);

  const kpis = [
    {
      label: "Tournaments",
      value: overview.tournamentCount.toString(),
      sub: `${overview.liveTournamentCount} live`,
      icon: Trophy,
    },
    {
      label: "Players",
      value: overview.playerCount.toString(),
      sub: "Central unique profiles",
      icon: UserPlus,
    },
    {
      label: "Teams",
      value: overview.teamCount.toString(),
      sub: "Franchises & clubs",
      icon: Users,
    },
    {
      label: "Upcoming Matches",
      value: overview.upcomingMatchesCount.toString(),
      sub: `${overview.totalMatchesCount} total fixtures`,
      icon: CalendarDays,
    },
  ];

  return (
    <AppShell
      isConnected={overview.isConnected}
      currentUser={currentUser}
      pageTitle="Super Admin Dashboard"
      pageSubtitle="Platform overview: tournaments, players, teams, upcoming fixtures, RBAC, and audit activity"
    >
      <SetupBanner isConnected={overview.isConnected} />

      {params.error === "unauthorized" ? (
        <div className="mb-6 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs font-medium text-rose-800">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            Access denied: Global Super Admin privileges are required to open the user management
            and role assignment console.
          </span>
        </div>
      ) : null}

      {/* Core KPI Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card key={kpi.label}>
              <CardContent className="flex items-start justify-between p-5">
                <div>
                  <p className="text-xs font-medium text-slate-500">{kpi.label}</p>
                  <p className="tabular-nums mt-1.5 text-2xl font-bold tracking-tight text-slate-900">
                    {kpi.value}
                  </p>
                  <p className="mt-1 text-xs font-medium text-emerald-700">{kpi.sub}</p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#0a1628] text-emerald-400">
                  <Icon className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Upcoming Matches & Recent Activity */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Upcoming Matches</CardTitle>
              <CardDescription>Scheduled fixtures across all active tournaments</CardDescription>
            </div>
            <CalendarDays className="h-4 w-4 text-emerald-600" />
          </CardHeader>
          <CardContent>
            {overview.upcomingMatches.length === 0 ? (
              <EmptyState
                icon={CalendarDays}
                title="No upcoming matches scheduled"
                description="Fixtures appear here once connected to Supabase and scheduled under an active tournament. Match scoring UI is planned for Phase 5."
              />
            ) : (
              <ul className="divide-y divide-slate-100">
                {overview.upcomingMatches.map((m) => (
                  <li key={m.id} className="flex items-center justify-between py-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {m.title ?? `Match #${m.match_number}`}
                      </p>
                      <p className="text-xs text-slate-500">
                        {m.venue ?? "Venue TBD"}
                        {m.city ? `, ${m.city}` : ""} · {formatDate(m.scheduled_at)}
                      </p>
                    </div>
                    <Badge variant="navy">{m.status.replaceAll("_", " ")}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Recent Activity</CardTitle>
              <CardDescription>Immutable audit trail of role, user, and platform events</CardDescription>
            </div>
            <Link
              href="/admin"
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
            >
              Audit Logs <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>
          <CardContent>
            {overview.recentActivity.length === 0 ? (
              <EmptyState
                icon={Activity}
                title="No activity recorded yet"
                description="Role assignments, account status changes, and tournament events will stream here from public.audit_logs once connected."
              />
            ) : (
              <ul className="divide-y divide-slate-100">
                {overview.recentActivity.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate font-mono text-xs font-semibold text-[#0a1628]">
                        {item.action}
                      </p>
                      <p className="text-[11px] text-slate-500">{item.entityType}</p>
                    </div>
                    <span className="shrink-0 text-[11px] text-slate-400">
                      {formatDateTime(item.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      {/* RBAC & Schema Foundation Row */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Database Security &amp; Schema Foundation</CardTitle>
              <CardDescription>
                Normalized PostgreSQL tables across all domains with RLS enforced on every table
              </CardDescription>
            </div>
            <Badge variant="success">
              <CheckCircle2 className="h-3.5 w-3.5" />
              35 RLS Tables
            </Badge>
          </CardHeader>
          <CardContent>
            <SchemaCoverageChart />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <div>
              <CardTitle>Role Hierarchy</CardTitle>
              <CardDescription>Global &amp; tournament-scoped RBAC</CardDescription>
            </div>
            <Shield className="h-4 w-4 text-emerald-600" />
          </CardHeader>
          <CardContent className="space-y-2.5">
            {overview.roleSummary.map((role) => (
              <div
                key={role.code}
                className="flex items-start justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5"
              >
                <div>
                  <p className="text-xs font-semibold text-slate-900">{role.name}</p>
                  <p className="text-[11px] text-slate-500">{role.scope}</p>
                </div>
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
