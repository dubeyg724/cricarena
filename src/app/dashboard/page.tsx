import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Gavel,
  Radio,
  Trophy,
  UserPlus,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { SetupBanner } from "@/components/layout/setup-banner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { getDashboardOverview } from "@/domain/services/platform.service";
import { getCurrentUserContext } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

const QUICK_ACTIONS = [
  {
    href: "/tournaments",
    label: "Create Tournament",
    description: "Set up a new season or league",
    icon: Trophy,
  },
  {
    href: "/players",
    label: "Add Player",
    description: "Register a central player profile",
    icon: UserPlus,
  },
  {
    href: "/teams",
    label: "Create Team",
    description: "Add franchises and manage squads",
    icon: Users,
  },
  {
    href: "/auctions",
    label: "Manage Auction",
    description: "Configure pools and live bidding",
    icon: Gavel,
  },
] as const;

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const [overview, currentUser, params] = await Promise.all([
    getDashboardOverview(),
    getCurrentUserContext(),
    searchParams,
  ]);

  const summaryCards = [
    {
      label: "Active Tournaments",
      value: overview.activeTournamentsCount,
      icon: Trophy,
    },
    {
      label: "Registered Players",
      value: overview.registeredPlayersCount,
      icon: UserPlus,
    },
    {
      label: "Registered Teams",
      value: overview.registeredTeamsCount,
      icon: Users,
    },
    {
      label: "Live Matches",
      value: overview.liveMatchesCount,
      icon: Radio,
    },
  ];

  const isSuperAdmin = Boolean(currentUser?.isSuperAdmin);

  return (
    <AppShell
      isConnected={overview.isConnected}
      currentUser={currentUser}
      pageTitle="Dashboard"
      pageSubtitle="Platform summary and quick actions"
    >
      <SetupBanner isConnected={overview.isConnected} />

      {params.error === "unauthorized" ? (
        <div className="mb-6 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs font-medium text-rose-800">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            Access denied: Global Super Admin privileges are required to open user management and
            settings.
          </span>
        </div>
      ) : null}

      {/* Four Primary Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {summaryCards.map((card) => {
          const Icon = card.icon;
          return (
            <Card key={card.label}>
              <CardContent className="flex items-center justify-between p-5">
                <div>
                  <p className="text-xs font-medium text-slate-500">{card.label}</p>
                  <p className="tabular-nums mt-1.5 text-3xl font-bold tracking-tight text-slate-900">
                    {overview.isConnected ? card.value : "—"}
                  </p>
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#0a1628] text-emerald-400">
                  <Icon className="h-5 w-5" />
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Compact Quick Actions */}
      <section className="mt-6">
        <h2 className="mb-3 text-sm font-semibold text-slate-900">Quick Actions</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {QUICK_ACTIONS.map((action) => {
            const Icon = action.icon;
            return (
              <Link
                key={action.href}
                href={action.href}
                className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition-colors hover:border-emerald-300 hover:bg-emerald-50/40"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 transition-colors group-hover:bg-emerald-600 group-hover:text-white">
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900">{action.label}</p>
                  <p className="truncate text-xs text-slate-500">{action.description}</p>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Compact Recent Activity (Latest 5) */}
      <Card className="mt-6">
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle>Recent Activity</CardTitle>
            <CardDescription>Latest five important platform events</CardDescription>
          </div>
          {isSuperAdmin ? (
            <Link
              href="/admin"
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
            >
              View Settings <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          ) : null}
        </CardHeader>
        <CardContent>
          {overview.recentActivity.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="No recent activity"
              description={
                overview.isConnected
                  ? "Important account, role, and tournament events will appear here automatically."
                  : "Connect Supabase to display live activity from the database."
              }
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
    </AppShell>
  );
}
