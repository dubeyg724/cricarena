"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  CalendarDays,
  Gavel,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Trophy,
  User,
  UserCheck,
  UserPlus,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ROLE_DEFINITIONS } from "@/lib/auth/rbac";
import { signOutAction } from "@/app/actions/auth.actions";
import { NotificationBell } from "@/components/layout/notification-bell";
import type { NotificationItem } from "@/domain/repositories/notifications.repository";
import type { RoleCode } from "@/domain/types/database";

type NavKey =
  | "dashboard"
  | "tournaments"
  | "players"
  | "teams"
  | "auction"
  | "matches"
  | "statistics"
  | "account_requests"
  | "settings";

interface NavItem {
  key: NavKey;
  href: string;
  label: string;
  icon: LucideIcon;
  badgeCount?: number;
}

export interface ShellUserSummary {
  id: string;
  email: string | null;
  phone?: string | null;
  fullName: string;
  displayName: string | null;
  globalRoles: RoleCode[];
  tournamentRoles?: Array<{ role: RoleCode }>;
  isSuperAdmin: boolean;
}

interface AppShellProps {
  children: React.ReactNode;
  isConnected: boolean;
  currentUser?: ShellUserSummary | null;
  pendingRequestsCount?: number;
  initialNotifications?: NotificationItem[];
  initialUnreadCount?: number;
  pageTitle?: string;
  pageSubtitle?: string;
}

const ROUTE_TITLES: Array<{ match: (path: string) => boolean; title: string; subtitle: string }> = [
  {
    match: (p) => p === "/dashboard",
    title: "Dashboard",
    subtitle: "Platform summary and quick actions",
  },
  {
    match: (p) => p.startsWith("/account-requests"),
    title: "Account Requests",
    subtitle: "Review pending, approved, and rejected player signups",
  },
  {
    match: (p) => p === "/tournaments",
    title: "Tournaments",
    subtitle: "Seasons, tournament configurations, and registration queues",
  },
  {
    match: (p) => p.startsWith("/tournaments/"),
    title: "Tournament Details",
    subtitle: "Settings, registrations, and overview",
  },
  {
    match: (p) => p === "/players",
    title: "Players",
    subtitle: "Central player profiles with search, filtering, and pagination",
  },
  {
    match: (p) => p.startsWith("/players/"),
    title: "Player Profile",
    subtitle: "Central profile, tournament participation, and career stats",
  },
  {
    match: (p) => p === "/register",
    title: "Player Registration",
    subtitle: "Create your player profile and apply to open tournaments",
  },
  {
    match: (p) => p.startsWith("/teams"),
    title: "Teams",
    subtitle: "Franchises, tournament squads, leadership, and purse ledger",
  },
  {
    match: (p) => p === "/auctions",
    title: "Auction",
    subtitle: "Auction sessions, rules, and approved player pools",
  },
  {
    match: (p) => p.startsWith("/auctions/"),
    title: "Live Auction Room",
    subtitle: "Real-time bidding, timer, and team purse tracking",
  },
  {
    match: (p) => p === "/matches",
    title: "Matches",
    subtitle: "Fixtures, match officials, toss, and live scoring",
  },
  {
    match: (p) => p.startsWith("/matches/"),
    title: "Match Centre",
    subtitle: "Live scorer and auto-generated scorecard",
  },
  {
    match: (p) => p.startsWith("/stats"),
    title: "Statistics",
    subtitle: "Leaderboards, career aggregates, awards, and points table",
  },
  {
    match: (p) => p.startsWith("/reports"),
    title: "Reports",
    subtitle: "Auction expenditure reports and exports",
  },
  {
    match: (p) => p.startsWith("/admin"),
    title: "Settings",
    subtitle: "User management, roles, and audit logs",
  },
  {
    match: (p) => p.startsWith("/profile"),
    title: "My Profile",
    subtitle: "Account details and assigned roles",
  },
];

function getVisibleNavKeys(
  isConnected: boolean,
  currentUser: ShellUserSummary | null | undefined
): Set<NavKey> {
  if (!isConnected) {
    return new Set<NavKey>([
      "dashboard",
      "tournaments",
      "players",
      "teams",
      "auction",
      "matches",
      "statistics",
      "account_requests",
      "settings",
    ]);
  }

  if (!currentUser) {
    return new Set<NavKey>(["tournaments", "players", "teams", "matches", "statistics"]);
  }

  if (currentUser.isSuperAdmin) {
    return new Set<NavKey>([
      "dashboard",
      "tournaments",
      "players",
      "teams",
      "auction",
      "matches",
      "statistics",
      "account_requests",
      "settings",
    ]);
  }

  const roleSet = new Set<RoleCode>(currentUser.globalRoles);
  for (const tr of currentUser.tournamentRoles ?? []) {
    roleSet.add(tr.role);
  }

  const keys = new Set<NavKey>(["settings"]);

  if (roleSet.has("tournament_admin")) {
    keys.add("dashboard");
    keys.add("tournaments");
    keys.add("players");
    keys.add("teams");
    keys.add("auction");
    keys.add("matches");
    keys.add("statistics");
    return keys;
  }

  if (roleSet.has("captain")) {
    keys.add("dashboard");
    keys.add("tournaments");
    keys.add("teams");
    keys.add("auction");
    keys.add("matches");
    keys.add("statistics");
  }

  if (roleSet.has("player")) {
    keys.add("dashboard");
    keys.add("tournaments");
    keys.add("players");
    keys.add("matches");
    keys.add("statistics");
  }

  if (roleSet.has("scorer")) {
    keys.add("dashboard");
    keys.add("matches");
    keys.add("statistics");
  }

  if (keys.size === 1) {
    keys.add("tournaments");
    keys.add("players");
    keys.add("teams");
    keys.add("matches");
    keys.add("statistics");
  }

  return keys;
}

export function AppShell({
  children,
  isConnected,
  currentUser,
  pendingRequestsCount = 0,
  initialNotifications = [],
  initialUnreadCount = 0,
  pageTitle,
  pageSubtitle,
}: AppShellProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  const routeMeta = ROUTE_TITLES.find((r) => r.match(pathname));
  const resolvedTitle = pageTitle ?? routeMeta?.title ?? "CricArena";
  const resolvedSubtitle = pageSubtitle ?? routeMeta?.subtitle;

  const primaryRole = currentUser?.isSuperAdmin
    ? ROLE_DEFINITIONS.super_admin.shortLabel
    : currentUser?.tournamentRoles?.[0]?.role
      ? ROLE_DEFINITIONS[currentUser.tournamentRoles[0].role].shortLabel
      : currentUser?.globalRoles[0]
        ? ROLE_DEFINITIONS[currentUser.globalRoles[0]].shortLabel
        : null;

  const settingsHref = currentUser?.isSuperAdmin ? "/admin" : "/profile";
  const visibleKeys = getVisibleNavKeys(isConnected, currentUser);

  const allNavItems: NavItem[] = [
    { key: "dashboard", href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { key: "tournaments", href: "/tournaments", label: "Tournaments", icon: Trophy },
    { key: "players", href: "/players", label: "Players", icon: UserPlus },
    { key: "teams", href: "/teams", label: "Teams", icon: Users },
    { key: "auction", href: "/auctions", label: "Auction", icon: Gavel },
    { key: "matches", href: "/matches", label: "Matches", icon: CalendarDays },
    { key: "statistics", href: "/stats", label: "Statistics", icon: BarChart3 },
    {
      key: "account_requests",
      href: "/account-requests",
      label: "Account Requests",
      icon: UserCheck,
      badgeCount: pendingRequestsCount,
    },
    { key: "settings", href: settingsHref, label: "Settings", icon: Settings },
  ];
  const navItems = allNavItems.filter((item) => visibleKeys.has(item.key));

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0a1628] text-slate-200">
      <div className="flex h-16 items-center justify-between border-b border-white/10 px-5">
        <Link href="/" className="flex items-center gap-2.5" onClick={() => setMobileOpen(false)}>
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500 text-[#060e1a]">
            <Trophy className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-bold tracking-tight text-white">CricArena</p>
            <p className="text-[11px] font-medium text-emerald-400">Tournament Suite</p>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/10 hover:text-white lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav aria-label="Sidebar navigation" className="flex-1 overflow-y-auto px-3 py-4">
        <ul className="space-y-1">
          {navItems.map((item) => {
            const isActive =
              item.key === "dashboard"
                ? pathname === "/dashboard"
                : item.key === "settings"
                  ? pathname === "/admin" ||
                    pathname.startsWith("/admin/") ||
                    pathname === "/profile" ||
                    pathname.startsWith("/profile/")
                  : pathname === item.href || pathname.startsWith(`${item.href}/`);
            const Icon = item.icon;
            return (
              <li key={item.key}>
                <Link
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={cn(
                    "flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                    isActive
                      ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-500/30"
                      : "text-slate-300 hover:bg-white/5 hover:text-white"
                  )}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon
                      className={cn(
                        "h-4 w-4 shrink-0",
                        isActive ? "text-emerald-400" : "text-slate-400"
                      )}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badgeCount && item.badgeCount > 0 ? (
                    <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-amber-400 px-1.5 text-[10px] font-bold text-[#0a1628]">
                      {item.badgeCount > 99 ? "99+" : item.badgeCount}
                    </span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="border-t border-white/10 p-4">
        {currentUser ? (
          <div className="space-y-2">
            <Link
              href="/profile"
              onClick={() => setMobileOpen(false)}
              className="block rounded-lg bg-white/5 px-3 py-2 transition-colors hover:bg-white/10"
            >
              <p className="truncate text-xs font-semibold text-white">
                {currentUser.displayName ?? currentUser.fullName}
              </p>
              <p className="truncate text-[11px] text-slate-400">
                {currentUser.email ?? currentUser.phone ?? ""}
              </p>
              {primaryRole ? (
                <span className="mt-1 inline-block rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                  {primaryRole}
                </span>
              ) : null}
            </Link>
            <form action={signOutAction}>
              <button
                type="submit"
                className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-slate-200 transition-colors hover:bg-rose-500/20 hover:text-rose-200"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </form>
          </div>
        ) : (
          <Link
            href="/login"
            onClick={() => setMobileOpen(false)}
            className="flex h-9 w-full items-center justify-center rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-white transition-colors hover:bg-white/10"
          >
            Sign In / Sign Up
          </Link>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#f4f6f9]">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 lg:block">
        {sidebarContent}
      </aside>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-60 max-w-[80vw] shadow-2xl transition-transform duration-200">
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      <div className="flex flex-1 flex-col lg:pl-60">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-2 text-slate-600 transition-colors hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-slate-900 sm:text-lg">
                {resolvedTitle}
              </h1>
              {resolvedSubtitle ? (
                <p className="hidden text-xs text-slate-500 sm:block">{resolvedSubtitle}</p>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {currentUser ? (
              <>
                <NotificationBell
                  userId={currentUser.id}
                  isConnected={isConnected}
                  initialNotifications={initialNotifications}
                  initialUnreadCount={initialUnreadCount}
                />
                <Link
                  href="/profile"
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200 transition-colors hover:bg-emerald-100"
                >
                  <User className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">
                    {currentUser.displayName ?? currentUser.fullName}
                  </span>
                  {primaryRole ? (
                    <span className="text-emerald-800/80">· {primaryRole}</span>
                  ) : null}
                </Link>
              </>
            ) : (
              <Link
                href="/login"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0a1628] px-3 text-xs font-medium text-white transition-colors hover:bg-[#11223d]"
              >
                <span>Sign In</span>
              </Link>
            )}
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
